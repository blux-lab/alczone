import React from 'react';
import {
  Hash,
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  Settings,
  Shield,
  Volume2,
} from 'lucide-react';
import type { Channel, PresenceStatus, SquadSettings, SquadUser, VoiceParticipant } from '../types/app';
import { ALCATRAZ_EMBLEM_URL, Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';

interface LeftSidebarProps {
  squad: SquadSettings;
  currentUser: SquadUser;
  channels: Channel[];
  users: SquadUser[];
  activeChannelId: string;
  unreadCounts: Record<string, number>;
  voiceParticipants: VoiceParticipant[];
  activeVoiceRoomId: string | null;
  muted: boolean;
  deafened: boolean;
  onSelectChannel: (channelId: string) => void;
  onJoinVoiceRoom: (roomId: string) => void;
  onOpenDm: (targetUserId: string) => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onTogglePresence: () => void;
  onOpenSettings: () => void;
  onOpenAdmin: () => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = React.memo(
  ({
    squad,
    currentUser,
    channels,
    users,
    activeChannelId,
    unreadCounts,
    voiceParticipants,
    activeVoiceRoomId,
    muted,
    deafened,
    onSelectChannel,
    onJoinVoiceRoom,
    onOpenDm,
    onToggleMute,
    onToggleDeafen,
    onTogglePresence,
    onOpenSettings,
    onOpenAdmin,
  }) => {
    const textChannels = channels.filter((c) => c.type === 'text');
    const voiceChannels = channels.filter((c) => c.type === 'voice');
    const dmPeers = users.filter((u) => u.id !== currentUser.id && u.status === 'active');

    const getDmId = (otherId: string) =>
      currentUser.id < otherId ? `dm:${currentUser.id}:${otherId}` : `dm:${otherId}:${currentUser.id}`;

    return (
      <aside className="flex h-full w-[260px] shrink-0 flex-col border-r border-slate-800/80 bg-[#0b0f1a]">
        {/* Squad Header with Logo */}
        <div className="flex items-center gap-3 border-b border-slate-800/80 px-4 py-3.5">
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-purple-500/40 bg-[#070911]">
            <img
              src={ALCATRAZ_EMBLEM_URL}
              alt="ALCATRAZ ZONE"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-sm font-bold tracking-wide text-white">
              {squad.squadName}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
              <span>Ozel Takim</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {users.length}/{squad.maxMembers}
              </span>
            </div>
          </div>
        </div>

        {/* Navigation Lists */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {/* Text Channels */}
          <div>
            <div className="mb-1.5 px-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Metin Kanallari
            </div>
            <div className="space-y-0.5">
              {textChannels.map((ch) => {
                const isActive = activeChannelId === ch.id;
                const unread = unreadCounts[ch.id] || 0;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => onSelectChannel(ch.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                      isActive
                        ? 'bg-purple-600/20 font-medium text-white'
                        : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Hash className={`h-4 w-4 shrink-0 ${isActive ? 'text-purple-400' : 'text-slate-500'}`} />
                      <span className="truncate">{ch.name}</span>
                    </span>
                    {unread > 0 && (
                      <span className="ml-2 shrink-0 rounded bg-purple-600 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
                        {unread}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Voice Rooms */}
          <div>
            <div className="mb-1.5 px-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Sesli Odalar
            </div>
            <div className="space-y-0.5">
              {voiceChannels.map((room) => {
                const count = voiceParticipants.filter((p) => p.roomId === room.id).length;
                const isJoined = activeVoiceRoomId === room.id;
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => onJoinVoiceRoom(room.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                      isJoined
                        ? 'bg-sky-500/15 font-medium text-sky-200'
                        : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Volume2 className={`h-4 w-4 shrink-0 ${isJoined ? 'text-sky-400' : 'text-slate-500'}`} />
                      <span className="truncate">{room.name}</span>
                    </span>
                    <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                      {count}/{squad.maxMembers}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direct Messages */}
          <div>
            <div className="mb-1.5 px-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Ozel Mesajlar
            </div>
            <div className="space-y-0.5">
              {dmPeers.length === 0 ? (
                <div className="px-2.5 py-2 text-xs text-slate-500">
                  Henuz baska aktif uye yok.
                </div>
              ) : (
                dmPeers.map((member) => {
                  const dmId = getDmId(member.id);
                  const isActive = activeChannelId === dmId;
                  const unread = unreadCounts[dmId] || 0;
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => onOpenDm(member.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
                        isActive
                          ? 'bg-purple-600/20 font-medium text-white'
                          : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Avatar
                          name={member.displayName}
                          avatarUrl={member.avatarUrl}
                          size="xs"
                          presence={member.presence}
                        />
                        <span className="truncate">{member.displayName}</span>
                      </span>
                      {unread > 0 && (
                        <span className="ml-2 shrink-0 rounded bg-purple-600 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
                          {unread}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </nav>

        {/* Quick Admin & Settings Bar */}
        <div className="space-y-1.5 border-t border-slate-800/80 px-2.5 py-2">
          <PWAInstallButton variant="compact" />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-[#101626] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-slate-300 transition-colors hover:border-purple-500/40 hover:text-white"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Ayarlar</span>
            </button>
            {currentUser.role === 'admin' && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-purple-200 transition-colors hover:bg-purple-500/20"
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Yonetici</span>
              </button>
            )}
          </div>
        </div>

        {/* User Profile Dock */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 bg-[#080b14] px-3 py-2.5">
          <button
            type="button"
            onClick={onTogglePresence}
            title="Durumu degistir (Cevrimici / Bosta)"
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 text-left transition-colors hover:bg-slate-800/40"
          >
            <Avatar
              name={currentUser.displayName}
              avatarUrl={currentUser.avatarUrl}
              size="sm"
              presence={currentUser.presence as PresenceStatus}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-white">
                {currentUser.displayName}
              </div>
              <div className="truncate text-[11px] text-slate-400">
                {currentUser.presence === 'idle' ? 'Bosta' : 'Cevrimici'}
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? 'Mikrofonu Ac' : 'Mikrofonu Kapat'}
              aria-label={muted ? 'Mikrofonu Ac' : 'Mikrofonu Kapat'}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                muted
                  ? 'bg-rose-500/20 text-rose-400 hover:bg-rose-500/30'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onToggleDeafen}
              title={deafened ? 'Kulakligi Ac' : 'Kulakligi Kapat'}
              aria-label={deafened ? 'Kulakligi Ac' : 'Kulakligi Kapat'}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                deafened
                  ? 'bg-rose-500/20 text-rose-400 hover:bg-rose-500/30'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {deafened ? <HeadphoneOff className="h-4 w-4" /> : <Headphones className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </aside>
    );
  }
);

LeftSidebar.displayName = 'LeftSidebar';
