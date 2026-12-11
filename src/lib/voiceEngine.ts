import type { AudioPreferences } from '../types/app';

export type VoiceConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface VoiceTelemetry {
  connectionState: VoiceConnectionState;
  peerCount: number;
  rttMs: number | null;
}

interface RemotePeerEntry {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
  stream: MediaStream | null;
  audioEl: HTMLAudioElement | null;
  analyser: AnalyserNode | null;
  gainNode: GainNode | null;
  sourceNode: MediaStreamAudioSourceNode | null;
}

type SignalSender = (targetUserId: string, signalType: 'offer' | 'answer' | 'ice', payload: unknown) => void;
type SpeakingBroadcast = (speaking: boolean) => void;
type LevelListener = (userId: string, level: number, speaking: boolean) => void;
type TelemetryListener = (telemetry: VoiceTelemetry) => void;

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export class VoiceEngine {
  private localUserId = '';
  private roomId: string | null = null;
  private prefs: AudioPreferences;
  private muted = false;
  private deafened = false;
  private pttActive = false;

  private rawStream: MediaStream | null = null;
  private processedStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localGateGain: GainNode | null = null;
  private localHighpass: BiquadFilterNode | null = null;

  private peers = new Map<string, RemotePeerEntry>();
  private userVolumes = new Map<string, number>(); // 0..2 (0%..200%)
  private speakingState = new Map<string, boolean>();

  private noiseFloor = 4;
  private gateOpenUntil = 0;
  private meterTimer: number | null = null;
  private statsTimer: number | null = null;
  private localSpeaking = false;

  // Mic test state
  private testStream: MediaStream | null = null;
  private testCtx: AudioContext | null = null;
  private testAnalyser: AnalyserNode | null = null;
  private testGain: GainNode | null = null;
  private testTimer: number | null = null;

  private onSignal: SignalSender;
  private onSpeakingChange: SpeakingBroadcast;
  private onAudioLevel: LevelListener;
  private onTelemetry: TelemetryListener;

  constructor(
    initialPrefs: AudioPreferences,
    callbacks: {
      onSignal: SignalSender;
      onSpeakingChange: SpeakingBroadcast;
      onAudioLevel: LevelListener;
      onTelemetry: TelemetryListener;
    }
  ) {
    this.prefs = initialPrefs;
    this.onSignal = callbacks.onSignal;
    this.onSpeakingChange = callbacks.onSpeakingChange;
    this.onAudioLevel = callbacks.onAudioLevel;
    this.onTelemetry = callbacks.onTelemetry;
  }

  public updatePreferences(next: AudioPreferences): void {
    const deviceChanged =
      next.inputDeviceId !== this.prefs.inputDeviceId ||
      next.noiseSuppression !== this.prefs.noiseSuppression ||
      next.echoCancellation !== this.prefs.echoCancellation ||
      next.autoGainControl !== this.prefs.autoGainControl;

    const outputChanged = next.outputDeviceId !== this.prefs.outputDeviceId;
    this.prefs = next;

    if (this.localHighpass) {
      this.localHighpass.frequency.value = next.noiseSuppression ? 95 : 20;
    }

    if (outputChanged) {
      for (const peer of this.peers.values()) {
        if (peer.audioEl) {
          this.applySinkId(peer.audioEl, next.outputDeviceId);
        }
      }
    }

    if (deviceChanged && this.roomId && this.localUserId) {
      this.reacquireMicrophone().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGateGain(0);
    if (muted && this.localSpeaking) {
      this.localSpeaking = false;
      this.onSpeakingChange(false);
      this.onAudioLevel(this.localUserId, 0, false);
    }
  }

  public setDeafened(deafened: boolean): void {
    this.deafened = deafened;
    for (const [uid, peer] of this.peers.entries()) {
      const vol = this.userVolumes.get(uid) ?? 1;
      if (peer.gainNode) {
        peer.gainNode.gain.value = deafened ? 0 : vol;
      }
      if (peer.audioEl) {
        peer.audioEl.muted = deafened;
      }
    }
    if (deafened && this.localSpeaking) {
      this.localSpeaking = false;
      this.onSpeakingChange(false);
      this.onAudioLevel(this.localUserId, 0, false);
    }
  }

  public setPttActive(active: boolean): void {
    if (this.pttActive === active) return;
    this.pttActive = active;
    if (!active && this.prefs.pushToTalk && this.localSpeaking) {
      this.localSpeaking = false;
      this.onSpeakingChange(false);
      this.onAudioLevel(this.localUserId, 0, false);
    }
  }

  public setUserVolume(userId: string, volume01to2: number): void {
    const clamped = Math.max(0, Math.min(2, volume01to2));
    this.userVolumes.set(userId, clamped);
    const peer = this.peers.get(userId);
    if (peer?.gainNode) {
      peer.gainNode.gain.value = this.deafened ? 0 : clamped;
    }
  }

  public getUserVolume(userId: string): number {
    return this.userVolumes.get(userId) ?? 1;
  }

  public async joinRoom(localUserId: string, roomId: string, muted: boolean, deafened: boolean): Promise<void> {
    this.leaveRoom();
    this.localUserId = localUserId;
    this.roomId = roomId;
    this.muted = muted;
    this.deafened = deafened;

    this.emitTelemetry('connecting', null);
    await this.setupLocalAudioPipeline();
    this.startMeterLoop();
    this.startStatsLoop();
    this.emitTelemetry('connected', null);
  }

  public leaveRoom(): void {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }

    for (const [uid, peer] of this.peers.entries()) {
      this.cleanupPeer(uid, peer);
    }
    this.peers.clear();
    this.speakingState.clear();

    if (this.rawStream) {
      for (const track of this.rawStream.getTracks()) track.stop();
      this.rawStream = null;
    }
    if (this.processedStream) {
      for (const track of this.processedStream.getTracks()) track.stop();
      this.processedStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.localAnalyser = null;
    this.localGateGain = null;
    this.localHighpass = null;
    this.localSpeaking = false;
    this.roomId = null;
    this.emitTelemetry('disconnected', null);
  }

  public syncParticipants(participantIds: string[]): void {
    if (!this.roomId || !this.localUserId) return;
    const remoteSet = new Set(participantIds.filter((id) => id !== this.localUserId));

    // Remove peers no longer in room
    for (const [uid, peer] of this.peers.entries()) {
      if (!remoteSet.has(uid)) {
        this.cleanupPeer(uid, peer);
        this.peers.delete(uid);
        this.onAudioLevel(uid, 0, false);
      }
    }

    // Create connections for new peers
    for (const remoteId of remoteSet) {
      if (!this.peers.has(remoteId)) {
        this.createPeer(remoteId);
      }
    }
  }

  public async handleSignal(
    fromUserId: string,
    signalType: 'offer' | 'answer' | 'ice',
    payload: unknown
  ): Promise<void> {
    if (!this.roomId || !this.localUserId) return;
    let peer = this.peers.get(fromUserId);
    if (!peer) {
      peer = this.createPeer(fromUserId);
    }

    const polite = this.localUserId > fromUserId;

    if (signalType === 'offer' || signalType === 'answer') {
      const description = payload as RTCSessionDescriptionInit;
      const offerCollision =
        signalType === 'offer' && (peer.makingOffer || peer.pc.signalingState !== 'stable');

      peer.ignoreOffer = !polite && offerCollision;
      if (peer.ignoreOffer) return;

      await peer.pc.setRemoteDescription(description);
      // Flush queued ICE candidates
      for (const cand of peer.pendingIce) {
        await peer.pc.addIceCandidate(cand).catch(() => {});
      }
      peer.pendingIce = [];

      if (signalType === 'offer') {
        await peer.pc.setLocalDescription();
        if (peer.pc.localDescription) {
          this.onSignal(fromUserId, 'answer', peer.pc.localDescription.toJSON());
        }
      }
      return;
    }

    if (signalType === 'ice') {
      const candidate = payload as RTCIceCandidateInit;
      if (peer.ignoreOffer) return;
      if (!peer.pc.remoteDescription) {
        peer.pendingIce.push(candidate);
      } else {
        await peer.pc.addIceCandidate(candidate).catch(() => {});
      }
    }
  }

  // Standalone Microphone Test for Settings Screen
  public async startMicTest(
    prefs: AudioPreferences,
    loopback: boolean,
    onMeter: (level0to100: number, isTriggered: boolean) => void
  ): Promise<void> {
    this.stopMicTest();
    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: prefs.echoCancellation,
      noiseSuppression: prefs.noiseSuppression,
      autoGainControl: prefs.autoGainControl,
    };
    if (prefs.inputDeviceId && prefs.inputDeviceId !== 'default') {
      audioConstraints.deviceId = { exact: prefs.inputDeviceId };
    }

    this.testStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.testCtx = new Ctx();
    const source = this.testCtx.createMediaStreamSource(this.testStream);
    const highpass = this.testCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = prefs.noiseSuppression ? 95 : 20;

    this.testAnalyser = this.testCtx.createAnalyser();
    this.testAnalyser.fftSize = 256;

    this.testGain = this.testCtx.createGain();
    this.testGain.gain.value = loopback ? 0.85 : 0;

    source.connect(highpass);
    highpass.connect(this.testAnalyser);
    this.testAnalyser.connect(this.testGain);
    this.testGain.connect(this.testCtx.destination);

    const buf = new Uint8Array(this.testAnalyser.fftSize);
    this.testTimer = window.setInterval(() => {
      if (!this.testAnalyser) return;
      const level = this.computeRmsLevel(this.testAnalyser, buf);
      const threshold = prefs.autoSensitivity ? 12 : prefs.sensitivityThreshold;
      onMeter(level, level >= threshold);
    }, 45);
  }

  public setMicTestLoopback(loopback: boolean): void {
    if (this.testGain) {
      this.testGain.gain.value = loopback ? 0.85 : 0;
    }
  }

  public stopMicTest(): void {
    if (this.testTimer !== null) {
      window.clearInterval(this.testTimer);
      this.testTimer = null;
    }
    if (this.testStream) {
      for (const t of this.testStream.getTracks()) t.stop();
      this.testStream = null;
    }
    if (this.testCtx) {
      this.testCtx.close().catch(() => {});
      this.testCtx = null;
    }
    this.testAnalyser = null;
    this.testGain = null;
  }

  private async setupLocalAudioPipeline(): Promise<void> {
    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: this.prefs.echoCancellation,
      noiseSuppression: this.prefs.noiseSuppression,
      autoGainControl: this.prefs.autoGainControl,
    };
    if (this.prefs.inputDeviceId && this.prefs.inputDeviceId !== 'default') {
      audioConstraints.deviceId = { exact: this.prefs.inputDeviceId };
    }

    this.rawStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioCtx = new Ctx();
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    const source = this.audioCtx.createMediaStreamSource(this.rawStream);
    this.localHighpass = this.audioCtx.createBiquadFilter();
    this.localHighpass.type = 'highpass';
    this.localHighpass.frequency.value = this.prefs.noiseSuppression ? 95 : 20;

    this.localAnalyser = this.audioCtx.createAnalyser();
    this.localAnalyser.fftSize = 256;

    this.localGateGain = this.audioCtx.createGain();
    this.localGateGain.gain.value = this.muted || this.deafened ? 0 : 1;

    const destination = this.audioCtx.createMediaStreamDestination();
    source.connect(this.localHighpass);
    this.localHighpass.connect(this.localAnalyser);
    this.localHighpass.connect(this.localGateGain);
    this.localGateGain.connect(destination);

    this.processedStream = destination.stream;
  }

  private async reacquireMicrophone(): Promise<void> {
    const oldRaw = this.rawStream;
    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: this.prefs.echoCancellation,
      noiseSuppression: this.prefs.noiseSuppression,
      autoGainControl: this.prefs.autoGainControl,
    };
    if (this.prefs.inputDeviceId && this.prefs.inputDeviceId !== 'default') {
      audioConstraints.deviceId = { exact: this.prefs.inputDeviceId };
    }

    const nextRaw = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    if (!this.audioCtx || !this.localHighpass) {
      for (const t of nextRaw.getTracks()) t.stop();
      return;
    }

    const nextSource = this.audioCtx.createMediaStreamSource(nextRaw);
    nextSource.connect(this.localHighpass);
    this.rawStream = nextRaw;
    if (oldRaw) {
      for (const t of oldRaw.getTracks()) t.stop();
    }
  }

  private createPeer(remoteUserId: string): RemotePeerEntry {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const entry: RemotePeerEntry = {
      pc,
      makingOffer: false,
      ignoreOffer: false,
      pendingIce: [],
      stream: null,
      audioEl: null,
      analyser: null,
      gainNode: null,
      sourceNode: null,
    };
    this.peers.set(remoteUserId, entry);

    if (this.processedStream) {
      for (const track of this.processedStream.getAudioTracks()) {
        pc.addTrack(track, this.processedStream);
      }
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.onSignal(remoteUserId, 'ice', event.candidate.toJSON());
      }
    };

    pc.onnegotiationneeded = async () => {
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) {
          this.onSignal(remoteUserId, 'offer', pc.localDescription.toJSON());
        }
      } catch {
        // Ignore negotiation race
      } finally {
        entry.makingOffer = false;
      }
    };

    pc.onconnectionstatechange = () => {
      this.refreshOverallConnectionState();
    };

    pc.ontrack = (event) => {
      const [remoteStream] = event.streams;
      if (!remoteStream) return;
      entry.stream = remoteStream;
      this.attachRemoteAudio(remoteUserId, entry, remoteStream);
    };

    return entry;
  }

  private attachRemoteAudio(remoteUserId: string, entry: RemotePeerEntry, stream: MediaStream): void {
    // Hidden audio element handles sinkId routing; GainNode + AnalyserNode handle per-user volume & real VAD
    const audioEl = new Audio();
    audioEl.srcObject = stream;
    audioEl.autoplay = true;
    audioEl.muted = this.deafened;
    this.applySinkId(audioEl, this.prefs.outputDeviceId);
    audioEl.play().catch(() => {});
    entry.audioEl = audioEl;

    if (this.audioCtx) {
      try {
        // Mute raw element so we don't double-play, and route through Web Audio GainNode
        audioEl.muted = true;
        const source = this.audioCtx.createMediaStreamSource(stream);
        const analyser = this.audioCtx.createAnalyser();
        analyser.fftSize = 256;
        const gainNode = this.audioCtx.createGain();
        const savedVol = this.userVolumes.get(remoteUserId) ?? 1;
        gainNode.gain.value = this.deafened ? 0 : savedVol;

        source.connect(analyser);
        analyser.connect(gainNode);
        gainNode.connect(this.audioCtx.destination);

        entry.sourceNode = source;
        entry.analyser = analyser;
        entry.gainNode = gainNode;
      } catch {
        audioEl.muted = this.deafened;
      }
    }
  }

  private applySinkId(audioEl: HTMLAudioElement, deviceId: string): void {
    const withSink = audioEl as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (typeof withSink.setSinkId === 'function' && deviceId && deviceId !== 'default') {
      withSink.setSinkId(deviceId).catch(() => {});
    }
  }

  private cleanupPeer(uid: string, peer: RemotePeerEntry): void {
    peer.pc.onicecandidate = null;
    peer.pc.ontrack = null;
    peer.pc.onnegotiationneeded = null;
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    if (peer.sourceNode) {
      try {
        peer.sourceNode.disconnect();
      } catch {}
    }
    if (peer.gainNode) {
      try {
        peer.gainNode.disconnect();
      } catch {}
    }
    if (peer.audioEl) {
      peer.audioEl.srcObject = null;
    }
    this.speakingState.delete(uid);
  }

  private applyGateGain(target: number): void {
    if (!this.localGateGain || !this.audioCtx) return;
    const clamped = this.muted || this.deafened ? 0 : target;
    this.localGateGain.gain.setTargetAtTime(clamped, this.audioCtx.currentTime, 0.018);
  }

  private startMeterLoop(): void {
    const buf = new Uint8Array(256);
    this.meterTimer = window.setInterval(() => {
      const now = performance.now();

      // Local microphone VAD + Noise Gate + PTT
      if (this.localAnalyser && this.localUserId) {
        const level = this.computeRmsLevel(this.localAnalyser, buf);

        if (this.muted || this.deafened) {
          this.applyGateGain(0);
          this.updateLocalSpeaking(false, 0);
        } else if (this.prefs.pushToTalk) {
          if (this.pttActive) {
            this.applyGateGain(1);
            const activeSpeech = level >= 6;
            this.updateLocalSpeaking(activeSpeech, level / 100);
          } else {
            this.applyGateGain(0);
            this.updateLocalSpeaking(false, 0);
          }
        } else {
          // Adaptive or manual threshold
          if (this.prefs.autoSensitivity) {
            // Slowly adapt noise floor when quiet
            if (level < this.noiseFloor + 8) {
              this.noiseFloor = this.noiseFloor * 0.96 + level * 0.04;
            }
          }
          const threshold = this.prefs.autoSensitivity
            ? Math.max(8, Math.min(42, this.noiseFloor * 1.45 + 6))
            : this.prefs.sensitivityThreshold;

          if (level >= threshold) {
            this.gateOpenUntil = now + 260;
          }
          const isSpeaking = now < this.gateOpenUntil;
          if (this.prefs.noiseGateEnabled) {
            this.applyGateGain(isSpeaking ? 1 : 0);
          } else {
            this.applyGateGain(1);
          }
          this.updateLocalSpeaking(isSpeaking, isSpeaking ? Math.min(1, level / 65) : 0);
        }
      }

      // Remote peers real-time analyser for visual speaking rings
      for (const [uid, peer] of this.peers.entries()) {
        if (!peer.analyser) continue;
        const level = this.computeRmsLevel(peer.analyser, buf);
        const speaking = !this.deafened && level >= 9;
        const prev = this.speakingState.get(uid) ?? false;
        if (prev !== speaking || speaking) {
          this.speakingState.set(uid, speaking);
          this.onAudioLevel(uid, speaking ? Math.min(1, level / 65) : 0, speaking);
        }
      }
    }, 45);
  }

  private updateLocalSpeaking(speaking: boolean, normalizedLevel: number): void {
    this.onAudioLevel(this.localUserId, normalizedLevel, speaking);
    if (speaking !== this.localSpeaking) {
      this.localSpeaking = speaking;
      this.onSpeakingChange(speaking);
    }
  }

  private startStatsLoop(): void {
    this.statsTimer = window.setInterval(async () => {
      let bestRtt: number | null = null;
      for (const peer of this.peers.values()) {
        if (peer.pc.connectionState !== 'connected') continue;
        try {
          const stats = await peer.pc.getStats();
          stats.forEach((report) => {
            if (report.type === 'candidate-pair' && report.state === 'succeeded' && typeof report.currentRoundTripTime === 'number') {
              const rtt = Math.round(report.currentRoundTripTime * 1000);
              bestRtt = bestRtt === null ? rtt : Math.min(bestRtt, rtt);
            }
          });
        } catch {
          // ignore stats errors
        }
      }
      this.refreshOverallConnectionState(bestRtt);
    }, 2500);
  }

  private refreshOverallConnectionState(rttMs: number | null = null): void {
    if (!this.roomId) {
      this.emitTelemetry('disconnected', null);
      return;
    }
    const states = Array.from(this.peers.values()).map((p) => p.pc.connectionState);
    if (states.some((s) => s === 'failed' || s === 'disconnected')) {
      this.emitTelemetry('reconnecting', rttMs);
      return;
    }
    if (states.some((s) => s === 'connecting' || s === 'new') && !states.some((s) => s === 'connected')) {
      this.emitTelemetry('connecting', rttMs);
      return;
    }
    this.emitTelemetry('connected', rttMs);
  }

  private emitTelemetry(connectionState: VoiceConnectionState, rttMs: number | null): void {
    this.onTelemetry({
      connectionState,
      peerCount: this.peers.size,
      rttMs,
    });
  }

  private computeRmsLevel(analyser: AnalyserNode, buf: Uint8Array<ArrayBuffer>): number {
    analyser.getByteTimeDomainData(buf);
    let sumSq = 0;
    for (let i = 0; i < buf.length; i++) {
      const normalized = (buf[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / buf.length);
    return Math.min(100, Math.round(rms * 240));
  }
}
