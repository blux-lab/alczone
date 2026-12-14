import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminModal } from './components/AdminModal';
import { AuthPortal } from './components/AuthPortal';
import { ALCATRAZ_EMBLEM_URL } from './components/Avatar';
import { ChatPanel } from './components/ChatPanel';
import { LeftSidebar } from './components/LeftSidebar';
import { OfflineIndicator } from './components/PWAInstallButton';
import { RightVoicePanel } from './components/RightVoicePanel';
import { SettingsModal } from './components/SettingsModal';
import { api, ApiError } from './lib/api';
import {
  playMessagePing,
  playMuteCue,
  playVoiceJoinCue,
  playVoiceLeaveCue,
} from './lib/soundEffects';
import { VoiceEngine, type VoiceTelemetry } from './lib/voiceEngine';
import type {
  AudioPreferences,
  AuthBootstrapState,
  Channel,
  ChatMessage,
  SquadSettings,
  SquadUser,
  VoiceParticipant,
} from './types/app';

const AUDIO_PREFS_KEY = 'az_audio_prefs_v1';

const DEFAULT_AUDIO_PREFS: AudioPreferences = {
  inputDeviceId: 'default',
  outputDeviceId: 'default',
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  noiseGateEnabled: true,
  autoSensitivity: true,
  sensitivityThreshold: 14,
  pushToTalk: false,
  pushToTalkKey: 'Space',
  notifySounds: true,
  animationsEnabled: true,
  compactMode: false,
  accentHue: 'purple',
};

function loadAudioPrefs(): AudioPreferences {
  try {
    const raw = localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return DEFAULT_AUDIO_PREFS;
    return { ...DEFAULT_AUDIO_PREFS, ...(JSON.parse(raw) as Partial<AudioPreferences>) };
  } catch {
    return DEFAULT_AUDIO_PREFS;
  }
}

declare global {
  interface Window {
    alcatrazDesktop?: {
      isElectron: boolean;
      onAppClosing?: (cb: () => Promise<void> | void) => () => void;
      notifyReadyToClose?: () => void;
    };
  }
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [bootstrap, setBootstrap] = useState<AuthBootstrapState | null>(null);
  const [currentUser, setCurrentUser] = useState<SquadUser | null>(null);

  const [squad, setSquad] = useState<SquadSettings>({
    squadName: 'ALCATRAZ ZONE',
    tagline: 'YOUR TEAM. YOUR ZONE. YOUR RULES.',
    rules: '',
    maxMembers: 10,
  });
  const [channels, setChannels] = useState<Channel[]>([]);
  const [users, setUsers] = useState<SquadUser[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string>('genel-sohbet');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});

  // Voice & Audio state
  const [audioPrefs, setAudioPrefs] = useState<AudioPreferences>(loadAudioPrefs);
  const [voiceParticipants, setVoiceParticipants] = useState<VoiceParticipant[]>([]);
  const [activeVoiceRoomId, setActiveVoiceRoomId] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [pttActive, setPttActive] = useState(false);
  const [userVolumes, setUserVolumes] = useState<Record<string, number>>({});
  const [voiceTelemetry, setVoiceTelemetry] = useState<VoiceTelemetry>({
    connectionState: 'disconnected',
    peerCount: 0,
    rttMs: null,
  });

  // Modals & Banner
  const [showSettings, setShowSettings] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [tabHidden, setTabHidden] = useState(false);

  // Refs for low-overhead real-time sync
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const voiceEngineRef = useRef<VoiceEngine | null>(null);
  const ringRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const activeChannelRef = useRef(activeChannelId);
  const audioPrefsRef = useRef(audioPrefs);
  const currentUserRef = useRef(currentUser);
  const activeVoiceRoomRef = useRef(activeVoiceRoomId);

  activeChannelRef.current = activeChannelId;
  audioPrefsRef.current = audioPrefs;
  currentUserRef.current = currentUser;
  activeVoiceRoomRef.current = activeVoiceRoomId;

  const showToast = useCallback((msg: string) => {
    setBannerNotice(msg);
    window.setTimeout(() => {
      setBannerNotice((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  // Track page visibility to pause animations in background
  useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const registerVoiceRingRef = useCallback((userId: string) => {
    return (el: HTMLDivElement | null) => {
      if (el) {
        ringRefs.current.set(userId, el);
      } else {
        ringRefs.current.delete(userId);
      }
    };
  }, []);

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  // Initialize VoiceEngine önce
  useEffect(() => {
    const engine = new VoiceEngine(audioPrefsRef.current, {
      onSignal: (targetUserId, signalType, payload) => {
        sendWs({ type: 'voice:signal', targetUserId, signalType, payload });
      },
      onSpeakingChange: (speaking) => {
        sendWs({ type: 'voice:update-state', speaking });
      },
      onAudioLevel: (userId, level, speaking) => {
        const el = ringRefs.current.get(userId);
        if (!el) return;
        el.dataset.speaking = speaking ? 'true' : 'false';
        el.style.setProperty('--voice-level', level.toFixed(2));
      },
      onTelemetry: (telemetry) => {
        setVoiceTelemetry(telemetry);
      },
    });
    voiceEngineRef.current = engine;
    return () => {
      engine.leaveRoom();
      engine.stopMicTest();
    };
  }, [sendWs]);

  const handleUpdateAudioPrefs = useCallback((next: AudioPreferences) => {
    setAudioPrefs(next);
    try {
      localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
    voiceEngineRef.current?.updatePreferences(next);
  }, []);

  const loadWorkspace = useCallback(async () => {
    const wsData = await api.getWorkspace();
    setSquad(wsData.squad);
    setChannels(wsData.channels);
    setUsers(wsData.users);
    setVoiceParticipants(wsData.voiceParticipants);
  }, []);

  const loadChannelMessages = useCallback(async (channelId: string) => {
    setLoadingMessages(true);
    try {
      const res = await api.getMessages(channelId);
      setMessages(res.messages);
    } catch {
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  // Startup Auth Check
  useEffect(() => {
    let mounted = true;
    const boot = async () => {
      try {
        const bs = await api.getBootstrap();
        if (!mounted) return;
        setBootstrap(bs);
        try {
          const me = await api.getMe();
          if (!mounted) return;
          setCurrentUser(me.user);
        } catch {
          // Not logged in yet
        }
      } catch {
        // Fallback bootstrap if server is restarting
      } finally {
        if (mounted) setBooting(false);
      }
    };
    boot();
    return () => {
      mounted = false;
    };
  }, []);

  // Connect WebSocket & Workspace when authenticated
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;

    const connectSocket = async () => {
      try {
        await loadWorkspace();
        await loadChannelMessages(activeChannelRef.current);

        const { ticket } = await api.getWsTicket();
        if (cancelled) return;

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(
          `${proto}//${window.location.host}/ws?ticket=${encodeURIComponent(ticket)}`
        );
        wsRef.current = ws;

        ws.onmessage = (event) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(event.data) as Record<string, unknown>;
          } catch {
            return;
          }

          const type = String(msg.type || '');

          if (type === 'init' && Array.isArray(msg.voiceParticipants)) {
            setVoiceParticipants(msg.voiceParticipants as VoiceParticipant[]);
            return;
          }

          if (type === 'presence:update') {
            const uid = String(msg.userId || '');
            const presence = msg.presence as SquadUser['presence'];
            setUsers((prev) => prev.map((u) => (u.id === uid ? { ...u, presence } : u)));
            setCurrentUser((prev) => (prev && prev.id === uid ? { ...prev, presence } : prev));
            return;
          }

          if (type === 'workspace:updated') {
            loadWorkspace().catch(() => {});
            return;
          }

          if (type === 'message:created') {
            const incoming = msg.message as ChatMessage;
            if (!incoming) return;
            const currentChan = activeChannelRef.current;

            if (incoming.channelId === currentChan) {
              setMessages((prev) => {
                if (prev.some((m) => m.id === incoming.id)) return prev;
                return [...prev, incoming];
              });
            } else {
              setUnreadCounts((prev) => ({
                ...prev,
                [incoming.channelId]: (prev[incoming.channelId] || 0) + 1,
              }));
            }

            if (
              incoming.senderId !== currentUserRef.current?.id &&
              audioPrefsRef.current.notifySounds
            ) {
              playMessagePing();
            }
            return;
          }

          if (type === 'reaction:updated') {
            const messageId = String(msg.messageId || '');
            const channelId = String(msg.channelId || '');
            if (channelId !== activeChannelRef.current) return;
            const reactions = msg.reactions as ChatMessage['reactions'];
            setMessages((prev) =>
              prev.map((m) => (m.id === messageId ? { ...m, reactions } : m))
            );
            return;
          }

          if (type === 'voice:state' && Array.isArray(msg.participants)) {
            const list = msg.participants as VoiceParticipant[];
            setVoiceParticipants(list);
            const activeRoom = activeVoiceRoomRef.current;
            if (activeRoom && voiceEngineRef.current) {
              const peerIds = list
                .filter((p) => p.roomId === activeRoom)
                .map((p) => p.userId);
              voiceEngineRef.current.syncParticipants(peerIds);
            }
            return;
          }

          if (type === 'voice:signal') {
            const fromUserId = String(msg.fromUserId || '');
            const signalType = msg.signalType as 'offer' | 'answer' | 'ice';
            voiceEngineRef.current?.handleSignal(fromUserId, signalType, msg.payload).catch(() => {});
            return;
          }

          if (type === 'voice:error') {
            showToast(String(msg.error || 'Ses odası hatası.'));
            return;
          }

          if (type === 'session:revoked') {
            showToast(String(msg.reason || 'Oturumunuz sonlandırıldı.'));
            voiceEngineRef.current?.leaveRoom();
            setActiveVoiceRoomId(null);
            setCurrentUser(null);
          }
        };

        ws.onclose = () => {
          wsRef.current = null;
          if (!cancelled && currentUserRef.current) {
            reconnectTimerRef.current = window.setTimeout(() => {
              connectSocket();
            }, 2500);
          }
        };
      } catch {
        if (!cancelled) {
          reconnectTimerRef.current = window.setTimeout(() => {
            connectSocket();
          }, 3000);
        }
      }
    };

    connectSocket();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [currentUser?.id, loadWorkspace, loadChannelMessages, showToast]);

  // Global Push-to-Talk key listener
  useEffect(() => {
    if (!activeVoiceRoomId || !audioPrefs.pushToTalk) {
      setPttActive(false);
      voiceEngineRef.current?.setPttActive(false);
      return;
    }

    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== audioPrefs.pushToTalkKey) return;
      if (audioPrefs.pushToTalkKey === 'Space' && isEditable(e.target)) return;
      if (!e.repeat) {
        setPttActive(true);
        voiceEngineRef.current?.setPttActive(true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== audioPrefs.pushToTalkKey) return;
      setPttActive(false);
      voiceEngineRef.current?.setPttActive(false);
    };

    const onBlur = () => {
      setPttActive(false);
      voiceEngineRef.current?.setPttActive(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [activeVoiceRoomId, audioPrefs.pushToTalk, audioPrefs.pushToTalkKey]);

  const handleSelectChannel = useCallback(
    (channelId: string) => {
      setActiveChannelId(channelId);
      setUnreadCounts((prev) => {
        if (!prev[channelId]) return prev;
        const copy = { ...prev };
        delete copy[channelId];
        return copy;
      });
      loadChannelMessages(channelId);
    },
    [loadChannelMessages]
  );

  const handleOpenDm = useCallback(
    (targetUserId: string) => {
      if (!currentUser) return;
      const dmId =
        currentUser.id < targetUserId
          ? `dm:${currentUser.id}:${targetUserId}`
          : `dm:${targetUserId}:${currentUser.id}`;
      handleSelectChannel(dmId);
    },
    [currentUser, handleSelectChannel]
  );

  const handleJoinVoiceRoom = useCallback(
    async (roomId: string) => {
      if (!currentUser || !voiceEngineRef.current) return;
      if (activeVoiceRoomId === roomId) return;
      try {
        await voiceEngineRef.current.joinRoom(currentUser.id, roomId, muted, deafened);
        setActiveVoiceRoomId(roomId);
        sendWs({ type: 'voice:join', roomId, muted, deafened });
        const peersInRoom = voiceParticipants
          .filter((p) => p.roomId === roomId)
          .map((p) => p.userId);
        voiceEngineRef.current.syncParticipants(peersInRoom);
        if (audioPrefs.notifySounds) playVoiceJoinCue();
      } catch {
        showToast('Mikrofon izni alınamadı. Lütfen tarayıcı veya Windows mikrofon iznini açın.');
      }
    },
    [currentUser, activeVoiceRoomId, muted, deafened, sendWs, voiceParticipants, audioPrefs.notifySounds, showToast]
  );

  const handleLeaveVoiceRoom = useCallback(() => {
    if (!activeVoiceRoomId) return;
    voiceEngineRef.current?.leaveRoom();
    setActiveVoiceRoomId(null);
    sendWs({ type: 'voice:leave' });
    if (audioPrefs.notifySounds) playVoiceLeaveCue();
  }, [activeVoiceRoomId, sendWs, audioPrefs.notifySounds]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      voiceEngineRef.current?.setMuted(next);
      if (activeVoiceRoomRef.current) {
        sendWs({ type: 'voice:update-state', muted: next });
      }
      if (audioPrefsRef.current.notifySounds) playMuteCue(next);
      return next;
    });
  }, [sendWs]);

  const handleToggleDeafen = useCallback(() => {
    setDeafened((prev) => {
      const next = !prev;
      voiceEngineRef.current?.setDeafened(next);
      if (activeVoiceRoomRef.current) {
        sendWs({ type: 'voice:update-state', deafened: next });
      }
      if (audioPrefsRef.current.notifySounds) playMuteCue(next);
      return next;
    });
  }, [sendWs]);

  const handleChangeUserVolume = useCallback((userId: string, volume0to200: number) => {
    setUserVolumes((prev) => ({ ...prev, [userId]: volume0to200 }));
    voiceEngineRef.current?.setUserVolume(userId, volume0to200 / 100);
  }, []);

  const handleTogglePresence = useCallback(() => {
    if (!currentUser) return;
    const next = currentUser.presence === 'idle' ? 'online' : 'idle';
    sendWs({ type: 'presence:set', presence: next });
  }, [currentUser, sendWs]);

  const handleSendMessage = useCallback(
    async (content: string) => {
      const res = await api.sendMessage(activeChannelId, content);
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message];
      });
    },
    [activeChannelId]
  );

  const handleToggleReaction = useCallback(async (messageId: string, emoji: string) => {
    const res = await api.toggleReaction(messageId, emoji);
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, reactions: res.reactions } : m))
    );
  }, []);

  const handleLogout = useCallback(async () => {
    voiceEngineRef.current?.leaveRoom();
    setActiveVoiceRoomId(null);
    sendWs({ type: 'voice:leave' });
    wsRef.current?.close();
    wsRef.current = null;
    try {
      await api.logout();
    } catch {
      // Ignore logout network failure
    }
    setShowSettings(false);
    setShowAdmin(false);
    setCurrentUser(null);
    const bs = await api.getBootstrap().catch(() => null);
    if (bs) setBootstrap(bs);
  }, [sendWs]);

  // Electron graceful window close termination
  useEffect(() => {
    if (!window.alcatrazDesktop?.onAppClosing) return;
    return window.alcatrazDesktop.onAppClosing(async () => {
      voiceEngineRef.current?.leaveRoom();
      sendWs({ type: 'voice:leave' });
      try {
        await api.logout();
      } catch {
        // Ignore
      }
      window.alcatrazDesktop?.notifyReadyToClose?.();
    });
  }, [sendWs]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) || null,
    [channels, activeChannelId]
  );

  const dmTargetUser = useMemo(() => {
    if (!currentUser || !activeChannelId.startsWith('dm:')) return null;
    const parts = activeChannelId.split(':');
    if (parts.length !== 3) return null;
    const otherId = parts[1] === currentUser.id ? parts[2] : parts[1];
    return users.find((u) => u.id === otherId) || null;
  }, [activeChannelId, currentUser, users]);

  const voiceRooms = useMemo(() => channels.filter((c) => c.type === 'voice'), [channels]);

  const rootPerfClasses = [
    !audioPrefs.animationsEnabled ? 'az-reduce-motion' : '',
    tabHidden ? 'az-paused' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (booting) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#070911]">
        <div className="w-56 overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0b0f1a] p-2 shadow-2xl">
          <img
            src={ALCATRAZ_EMBLEM_URL}
            alt="ALCATRAZ ZONE"
            referrerPolicy="no-referrer"
            className="aspect-[16/10] w-full rounded-xl object-cover"
          />
        </div>
        <div className="mt-5 font-display text-lg font-bold tracking-wider text-white">
          ALCATRAZ ZONE
        </div>
        <div className="mt-1 text-xs tracking-[0.16em] text-sky-400">
          YOUR TEAM. YOUR ZONE. YOUR RULES.
        </div>
      </div>
    );
  }

  if (!currentUser && bootstrap) {
    return (
      <div className={`az-cyberpunk ${rootPerfClasses}`}>
        <AuthPortal
          bootstrap={bootstrap}
          onAuthenticated={(user) => {
            setCurrentUser(user);
            api
              .getBootstrap()
              .then(setBootstrap)
              .catch(() => {});
          }}
        />
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#070911] p-6 text-sm text-slate-300">
        Sunucuya baglaniliyor...
      </div>
    );
  }

  return (
    <div className={`az-cyberpunk flex h-screen w-screen overflow-hidden bg-[#070911] ${rootPerfClasses}`}>
      <LeftSidebar
        squad={squad}
        currentUser={currentUser}
        channels={channels}
        users={users}
        activeChannelId={activeChannelId}
        unreadCounts={unreadCounts}
        voiceParticipants={voiceParticipants}
        activeVoiceRoomId={activeVoiceRoomId}
        muted={muted}
        deafened={deafened}
        onSelectChannel={handleSelectChannel}
        onJoinVoiceRoom={handleJoinVoiceRoom}
        onOpenDm={handleOpenDm}
        onToggleMute={handleToggleMute}
        onToggleDeafen={handleToggleDeafen}
        onTogglePresence={handleTogglePresence}
        onOpenSettings={() => setShowSettings(true)}
        onOpenAdmin={() => setShowAdmin(true)}
      />

      <ChatPanel
        squad={squad}
        currentUser={currentUser}
        activeChannel={activeChannel}
        dmTargetUser={dmTargetUser}
        messages={messages}
        loadingMessages={loadingMessages}
        compactMode={audioPrefs.compactMode}
        onSendMessage={handleSendMessage}
        onToggleReaction={handleToggleReaction}
      />

      <RightVoicePanel
        squad={squad}
        currentUser={currentUser}
        voiceRooms={voiceRooms}
        users={users}
        voiceParticipants={voiceParticipants}
        activeVoiceRoomId={activeVoiceRoomId}
        voiceTelemetry={voiceTelemetry}
        muted={muted}
        deafened={deafened}
        pttActive={pttActive}
        audioPrefs={audioPrefs}
        userVolumes={userVolumes}
        registerVoiceRingRef={registerVoiceRingRef}
        onJoinVoiceRoom={handleJoinVoiceRoom}
        onLeaveVoiceRoom={handleLeaveVoiceRoom}
        onToggleMute={handleToggleMute}
        onToggleDeafen={handleToggleDeafen}
        onChangeUserVolume={handleChangeUserVolume}
        onOpenDm={handleOpenDm}
      />

      {bannerNotice && (
        <div
          role="status"
          className="fixed top-4 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-purple-500/50 bg-[#101626] px-4 py-2 text-xs font-medium text-white shadow-xl"
        >
          {bannerNotice}
        </div>
      )}

      {showSettings && (
        <SettingsModal
          currentUser={currentUser}
          audioPrefs={audioPrefs}
          voiceEngine={voiceEngineRef.current}
          onUpdateAudioPrefs={handleUpdateAudioPrefs}
          onUserUpdated={(updated) => {
            setCurrentUser(updated);
            loadWorkspace().catch(() => {});
          }}
          onLogout={handleLogout}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showAdmin && currentUser.role === 'admin' && (
        <AdminModal
          squad={squad}
          users={users}
          onRefreshWorkspace={loadWorkspace}
          onClose={() => setShowAdmin(false)}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
