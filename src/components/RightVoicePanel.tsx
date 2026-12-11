import React from 'react';
import {
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Volume2,
  Wifi,
} from 'lucide-react';
import type { VoiceTelemetry } from '../lib/voiceEngine';
import type { AudioPreferences, Channel, SquadSettings, SquadUser, VoiceParticipant } from '../types/app';
import { Avatar } from './Avatar';

interface RightVoicePanelProps {
  squad: SquadSettings;
  currentUser: SquadUser;
  voiceRooms: Channel[];
  users: SquadUser[];
  voiceParticipants: VoiceParticipant[];
  activeVoiceRoomId: string | null;
  voiceTelemetry: VoiceTelemetry;
  muted: boolean;
  deafened: boolean;
  pttActive: boolean;
  audioPrefs: AudioPreferences;
  userVolumes: Record<string, number>;
  registerVoiceRingRef: (userId: string) => (el: HTMLDivElement | null) => void;
  onJoinVoiceRoom: (roomId: string) => void;
  onLeaveVoiceRoom: () => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onChangeUserVolume: (userId: string, volume0to200: number) => void;
  onOpenDm: (targetUserId: string) => void;
}

const CONNECTION_TEXT: Record<VoiceTelemetry['connectionState'], string> = {
  disconnected: 'Hazir',
  connecting: 'Baglaniyor...',
  connected: 'Ses Bagli',
  reconnecting: 'Yeniden Baglaniyor...',
};

export const RightVoicePanel: React.FC<RightVoicePanelProps> = React.memo(
  ({
    squad,
    currentUser,
    voiceRooms,
    users,
    voiceParticipants,
    activeVoiceRoomId,
    voiceTelemetry,
    muted,
    deafened,
    pttActive,
    audioPrefs,
    userVolumes,
    registerVoiceRingRef,
    onJoinVoiceRoom,
    onLeaveVoiceRoom,
    onToggleMute,
    onToggleDeafen,
    onChangeUserVolume,
    onOpenDm,
  }) => {
    const primaryRoom =
      voiceRooms.find((r) => r.id === activeVoiceRoomId) || voiceRooms[0] || null;
    const roomParticipants = primaryRoom
      ? voiceParticipants.filter((p) => p.roomId === primaryRoom.id)
      : [];

    const onlineUsers = users.filter((u) => u.status === 'active' && u.presence !== 'offline');
    const offlineUsers = users.filter((u) => u.status === 'active' && u.presence === 'offline');

    return (
      <aside className="flex h-full w-[296px] shrink-0 flex-col border-l border-slate-800/80 bg-[#0b0f1a]">
        {/* Voice Room Card */}
        <div className="border-b border-slate-800/80 p-4">
          <div className="rounded-xl border border-slate-800 bg-[#101626] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-sky-400">
                  <Volume2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{primaryRoom?.name ?? 'Ana Ses Odasi'}</span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Wifi
                      className={`h-3 w-3 ${
                        voiceTelemetry.connectionState === 'connected'
                          ? 'text-emerald-400'
                          : voiceTelemetry.connectionState === 'connecting' ||
                              voiceTelemetry.connectionState === 'reconnecting'
                            ? 'text-amber-400'
                            : 'text-slate-500'
                      }`}
                    />
                    <span>{CONNECTION_TEXT[voiceTelemetry.connectionState]}</span>
                  </span>
                  {voiceTelemetry.rttMs !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{voiceTelemetry.rttMs} ms</span>
                    </>
                  )}
                </div>
              </div>

              <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                {roomParticipants.length}/{squad.maxMembers}
              </span>
            </div>

            {/* Push-to-Talk Live Indicator */}
            {activeVoiceRoomId && audioPrefs.pushToTalk && (
              <div
                className={`mt-2.5 flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] ${
                  pttActive
                    ? 'border-purple-500/60 bg-purple-500/20 text-purple-100'
                    : 'border-slate-800 bg-[#070911] text-slate-400'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Radio className="h-3 w-3" />
                  <span>Bas-Konus ({audioPrefs.pushToTalkKey})</span>
                </span>
                <span className="font-medium">{pttActive ? 'Acik' : 'Beklemede'}</span>
              </div>
            )}

            {/* Participants Inside Voice Room */}
            <div className="mt-3 space-y-2.5">
              {roomParticipants.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 px-3 py-3 text-center text-xs text-slate-500">
                  Odada su an kimse yok. Konusmaya baslamak icin katil.
                </div>
              ) : (
                roomParticipants.map((participant) => {
                  const isSelf = participant.userId === currentUser.id;
                  const volPercent = userVolumes[participant.userId] ?? 100;
                  return (
                    <div
                      key={participant.userId}
                      className="rounded-lg bg-[#0b0f1a]/80 px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar
                            name={participant.displayName}
                            avatarUrl={participant.avatarUrl}
                            size="sm"
                            muted={participant.muted || participant.deafened}
                            speaking={participant.speaking && !participant.muted && !participant.deafened}
                            ringRef={registerVoiceRingRef(participant.userId)}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-white">
                              {participant.displayName}
                              {isSelf ? ' (Sen)' : ''}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {participant.deafened
                                ? 'Sagirlastrildi'
                                : participant.muted
                                  ? 'Mikrofon Kapali'
                                  : 'Bagli'}
                            </div>
                          </div>
                        </div>

                        {participant.deafened ? (
                          <HeadphoneOff className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                        ) : participant.muted ? (
                          <MicOff className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                        ) : (
                          <Mic className="h-3.5 w-3.5 shrink-0 text-purple-400" />
                        )}
                      </div>

                      {/* Per-user volume slider for remote peers */}
                      {!isSelf && (
                        <div className="mt-2 flex items-center gap-2">
                          <Volume2 className="h-3 w-3 shrink-0 text-slate-500" />
                          <input
                            type="range"
                            min={0}
                            max={200}
                            value={volPercent}
                            onChange={(e) =>
                              onChangeUserVolume(participant.userId, Number(e.target.value))
                            }
                            aria-label={`${participant.displayName} ses seviyesi`}
                            className="h-1 flex-1 cursor-pointer accent-purple-500"
                          />
                          <span className="w-9 text-right font-mono text-[10px] text-slate-400 tabular-nums">
                            {volPercent}%
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Room Actions & Mic/Headphone Controls */}
            <div className="mt-3.5 flex items-center gap-2">
              {activeVoiceRoomId ? (
                <button
                  type="button"
                  onClick={onLeaveVoiceRoom}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold whitespace-nowrap text-rose-200 transition-colors hover:bg-rose-500/25"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  <span>Odadan Ayril</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => primaryRoom && onJoinVoiceRoom(primaryRoom.id)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#9333EA] to-[#0EA5E9] px-3 py-2 text-xs font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-95"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Ses Odasina Katil</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleMute}
                title={muted ? 'Mikrofonu Ac' : 'Mikrofonu Kapat'}
                aria-label={muted ? 'Mikrofonu Ac' : 'Mikrofonu Kapat'}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                  muted
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                    : 'border-slate-800 bg-[#070911] text-slate-300 hover:border-slate-700 hover:text-white'
                }`}
              >
                {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={onToggleDeafen}
                title={deafened ? 'Kulakligi Ac' : 'Kulakligi Kapat'}
                aria-label={deafened ? 'Kulakligi Ac' : 'Kulakligi Kapat'}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                  deafened
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                    : 'border-slate-800 bg-[#070911] text-slate-300 hover:border-slate-700 hover:text-white'
                }`}
              >
                {deafened ? <HeadphoneOff className="h-4 w-4" /> : <Headphones className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Squad Roster (Max 5 Members) */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            <span>Cevrimici Uyeler</span>
            <span className="font-mono tabular-nums">{onlineUsers.length}</span>
          </div>

          <div className="space-y-1">
            {onlineUsers.map((u) => {
              const isSelf = u.id === currentUser.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={isSelf}
                  onClick={() => !isSelf && onOpenDm(u.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
                    isSelf ? 'cursor-default' : 'hover:bg-slate-800/45'
                  }`}
                >
                  <Avatar
                    name={u.displayName}
                    avatarUrl={u.avatarUrl}
                    size="xs"
                    presence={u.presence}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-slate-100">
                        {u.displayName}
                      </span>
                      {u.role === 'admin' && (
                        <span className="shrink-0 text-[10px] font-medium text-purple-400">
                          Kurucu
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-slate-500">
                      {u.presence === 'idle' ? 'Bosta' : 'Cevrimici'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {offlineUsers.length > 0 && (
            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                <span>Cevrimdisi</span>
                <span className="font-mono tabular-nums">{offlineUsers.length}</span>
              </div>
              <div className="space-y-1">
                {offlineUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => onOpenDm(u.id)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left opacity-65 transition-opacity hover:bg-slate-800/45 hover:opacity-100"
                  >
                    <Avatar
                      name={u.displayName}
                      avatarUrl={u.avatarUrl}
                      size="xs"
                      presence="offline"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-slate-300">
                        {u.displayName}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">Cevrimdisi</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    );
  }
);

RightVoicePanel.displayName = 'RightVoicePanel';
