import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, BookOpen, Hash, Send, Smile, SmilePlus } from 'lucide-react';
import type { Channel, ChatMessage, SquadSettings, SquadUser } from '../types/app';
import { Avatar } from './Avatar';

interface ChatPanelProps {
  squad: SquadSettings;
  currentUser: SquadUser;
  activeChannel: Channel | null;
  dmTargetUser: SquadUser | null;
  messages: ChatMessage[];
  loadingMessages: boolean;
  compactMode: boolean;
  onSendMessage: (content: string) => Promise<void>;
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>;
}

const QUICK_EMOJIS = ['🔥', '👍', '💜', '⚡', '🎯', '😂', '👀', '🫡'];
const COMPOSER_EMOJIS = [
  '🔥', '⚡', '💜', '🩵', '🎯', '🏆', '🎮', '🎧',
  '👍', '👏', '🙌', '🫡', '😂', '😎', '🤯', '👀',
  '✅', '❌', '🚀', '💥', '🛡️', '👑', '⚔️', '🔊',
];

function formatMessageTime(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const time = date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return time;
  const day = date.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
  return `${day} ${time}`;
}

function renderSafeMessageContent(text: string): React.ReactNode {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, idx) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sky-400 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-300"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

interface MessageRowProps {
  message: ChatMessage;
  currentUserId: string;
  compactMode: boolean;
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>;
}

const MessageRow: React.FC<MessageRowProps> = React.memo(
  ({ message, currentUserId, compactMode, onToggleReaction }) => {
    const [showPicker, setShowPicker] = useState(false);

    return (
      <div
        className={`group relative flex items-start gap-3 rounded-lg px-3 transition-colors hover:bg-slate-800/35 ${
          compactMode ? 'py-1.5' : 'py-2.5'
        }`}
      >
        <Avatar
          name={message.senderName}
          avatarUrl={message.senderAvatar}
          size={compactMode ? 'xs' : 'sm'}
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-sm font-semibold text-white">{message.senderName}</span>
            {message.senderRole === 'admin' && (
              <span className="text-[11px] font-medium text-purple-400">Kurucu</span>
            )}
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {formatMessageTime(message.createdAt)}
            </span>
          </div>

          <p className="mt-0.5 text-[14px] leading-relaxed break-words whitespace-pre-wrap text-slate-200">
            {renderSafeMessageContent(message.content)}
          </p>

          {message.reactions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {message.reactions.map((r) => {
                const reacted = r.userIds.includes(currentUserId);
                return (
                  <button
                    key={r.emoji}
                    type="button"
                    onClick={() => onToggleReaction(message.id, r.emoji)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors ${
                      reacted
                        ? 'border-purple-500/60 bg-purple-500/20 text-purple-100'
                        : 'border-slate-800 bg-[#101626] text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span>{r.emoji}</span>
                    <span className="font-mono text-[11px] tabular-nums">{r.userIds.length}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Hover Reaction Trigger */}
        <div className="relative shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            onClick={() => setShowPicker((prev) => !prev)}
            title="Tepki Ekle"
            aria-label="Tepki Ekle"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-800 bg-[#101626] text-slate-400 hover:border-purple-500/50 hover:text-white"
          >
            <SmilePlus className="h-3.5 w-3.5" />
          </button>

          {showPicker && (
            <div
              onMouseLeave={() => setShowPicker(false)}
              className="absolute top-8 right-0 z-30 flex items-center gap-1 rounded-lg border border-slate-700/80 bg-[#101626] p-1.5 shadow-xl"
            >
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    onToggleReaction(message.id, em);
                    setShowPicker(false);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded hover:bg-slate-800"
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
);

MessageRow.displayName = 'MessageRow';

export const ChatPanel: React.FC<ChatPanelProps> = ({
  squad,
  currentUser,
  activeChannel,
  dmTargetUser,
  messages,
  loadingMessages,
  compactMode,
  onSendMessage,
  onToggleReaction,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [showEmojiTray, setShowEmojiTray] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [hasNewBelow, setHasNewBelow] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevLengthRef = useRef(messages.length);

  const channelTitle = useMemo(() => {
    if (dmTargetUser) return dmTargetUser.displayName;
    return activeChannel ? activeChannel.name : 'genel-sohbet';
  }, [activeChannel, dmTargetUser]);

  const channelSubtitle = useMemo(() => {
    if (dmTargetUser) return `@${dmTargetUser.username} ile ozel sohbet`;
    return activeChannel?.description || squad.tagline;
  }, [activeChannel, dmTargetUser, squad.tagline]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    isNearBottomRef.current = true;
    setHasNewBelow(false);
  }, [activeChannel?.id, dmTargetUser?.id]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const grew = messages.length > prevLengthRef.current;
    prevLengthRef.current = messages.length;
    if (!grew) return;

    if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setHasNewBelow(false);
    } else {
      setHasNewBelow(true);
    }
  }, [messages.length]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceFromBottom < 80;
    isNearBottomRef.current = near;
    if (near) setHasNewBelow(false);
  };

  const scrollToBottom = () => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setHasNewBelow(false);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    setDraft('');
    setShowEmojiTray(false);
    try {
      await onSendMessage(content);
      scrollToBottom();
    } catch {
      setDraft(content);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-[#070911]">
      {/* Channel Top Bar */}
      <header className="flex h-[65px] shrink-0 items-center justify-between gap-4 border-b border-slate-800/80 bg-[#0b0f1a]/80 px-5">
        <div className="flex min-w-0 items-center gap-3">
          {dmTargetUser ? (
            <Avatar
              name={dmTargetUser.displayName}
              avatarUrl={dmTargetUser.avatarUrl}
              size="sm"
              presence={dmTargetUser.presence}
            />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#101626] text-purple-400">
              <Hash className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="truncate font-display text-base font-semibold text-white">
              {channelTitle}
            </h1>
            <p className="truncate text-xs text-slate-400">{channelSubtitle}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowRules((v) => !v)}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
            showRules
              ? 'border-purple-500/50 bg-purple-500/15 text-purple-200'
              : 'border-slate-800 bg-[#101626] text-slate-300 hover:border-slate-700 hover:text-white'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>Takim Kurallari</span>
        </button>
      </header>

      {/* Expandable Squad Rules Strip */}
      {showRules && (
        <div className="border-b border-purple-500/30 bg-[#101626] px-5 py-3 text-xs text-slate-300">
          <div className="font-semibold text-purple-300">
            {squad.squadName} · {squad.tagline}
          </div>
          <p className="mt-1 leading-relaxed text-slate-400">{squad.rules}</p>
        </div>
      )}

      {/* Messages Viewport */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-3 py-4"
      >
        {loadingMessages ? (
          <div className="space-y-3 px-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-start gap-3 py-2">
                <div className="h-9 w-9 shrink-0 rounded-full bg-slate-800/70" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-32 rounded bg-slate-800/70" />
                  <div className="h-4 w-2/3 rounded bg-slate-800/50" />
                </div>
              </div>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-[#101626] text-purple-400">
              <Hash className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-lg font-semibold text-white">
              {dmTargetUser
                ? `${dmTargetUser.displayName} ile ozel sohbet baslangici`
                : `#${channelTitle} kanalina hos geldin`}
            </h2>
            <p className="mt-1 max-w-md text-sm text-slate-400">
              Bu alanda henuz mesaj yok. Ilk mesaji asagidan gonderebilirsin.
            </p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {messages.map((msg) => (
              <MessageRow
                key={msg.id}
                message={msg}
                currentUserId={currentUser.id}
                compactMode={compactMode}
                onToggleReaction={onToggleReaction}
              />
            ))}
          </div>
        )}
      </div>

      {/* Unread Jump Banner */}
      {hasNewBelow && (
        <div className="pointer-events-none absolute right-6 bottom-24 z-20">
          <button
            type="button"
            onClick={scrollToBottom}
            className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-purple-500/50 bg-[#101626] px-3 py-1.5 text-xs font-medium text-purple-200 shadow-lg hover:bg-purple-600/20"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            <span>Yeni mesajlar</span>
          </button>
        </div>
      )}

      {/* Message Composer */}
      <div className="relative shrink-0 border-t border-slate-800/80 bg-[#0b0f1a]/60 px-4 py-3">
        {showEmojiTray && (
          <div className="absolute right-4 bottom-20 z-30 w-72 rounded-xl border border-slate-700/80 bg-[#101626] p-3 shadow-2xl">
            <div className="mb-2 text-xs font-medium text-slate-400">Hizli Emoji Ekle</div>
            <div className="grid grid-cols-8 gap-1">
              {COMPOSER_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setDraft((prev) => `${prev}${em}`)}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-base transition-colors hover:bg-slate-800"
                >
                  {em}
                </button>
              ))}
            </div>
          </div>
        )}

        <form
          onSubmit={handleSend}
          className="flex items-end gap-2 rounded-xl border border-slate-800 bg-[#070911] px-3 py-2 focus-within:border-purple-500/60"
        >
          <textarea
            rows={1}
            maxLength={2000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              dmTargetUser
                ? `${dmTargetUser.displayName} kullanicisina mesaj gonder...`
                : `#${channelTitle} kanalina mesaj yaz...`
            }
            className="max-h-32 min-h-[24px] flex-1 resize-none bg-transparent py-1 text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />

          <button
            type="button"
            onClick={() => setShowEmojiTray((v) => !v)}
            title="Emoji Sec"
            aria-label="Emoji Sec"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-purple-300"
          >
            <Smile className="h-4 w-4" />
          </button>

          <button
            type="submit"
            disabled={!draft.trim() || sending}
            title="Mesaj Gonder"
            aria-label="Mesaj Gonder"
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#9333EA] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#7e22ce] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Gonder</span>
          </button>
        </form>
      </div>
    </main>
  );
};
