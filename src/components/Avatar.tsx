import React from 'react';
import { MicOff } from 'lucide-react';
import type { PresenceStatus } from '../types/app';

export const ALCATRAZ_EMBLEM_URL = '/assets/aistudio/Neon_Alcatraz_Zone_Gaming_Amblemi_38b97112.png';

interface AvatarProps {
  name: string;
  avatarUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  presence?: PresenceStatus;
  muted?: boolean;
  ringRef?: (el: HTMLDivElement | null) => void;
  speaking?: boolean;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-7 w-7 text-xs',
  sm: 'h-9 w-9 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
};

const PRESENCE_COLOR: Record<PresenceStatus, string> = {
  online: 'bg-emerald-400',
  idle: 'bg-amber-400',
  offline: 'bg-slate-600',
};

const PRESENCE_LABEL: Record<PresenceStatus, string> = {
  online: 'Cevrimici',
  idle: 'Bosta',
  offline: 'Cevrimdisi',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'AZ';
}

export const Avatar: React.FC<AvatarProps> = React.memo(
  ({ name, avatarUrl, size = 'md', presence, muted, ringRef, speaking = false }) => {
    const [imgFailed, setImgFailed] = React.useState(false);

    React.useEffect(() => {
      setImgFailed(false);
    }, [avatarUrl]);

    const showImage = Boolean(avatarUrl) && !imgFailed;

    return (
      <div
        ref={ringRef}
        data-speaking={speaking ? 'true' : 'false'}
        className="voice-ring relative inline-flex shrink-0 items-center justify-center"
      >
        <div className="voice-ring-glow" aria-hidden="true" />
        <div
          className={`${SIZE_CLASSES[size]} relative flex items-center justify-center overflow-hidden rounded-full border border-slate-700/80 bg-gradient-to-br from-[#1b2238] via-[#131829] to-[#0a0d16] font-display font-semibold text-slate-100 select-none`}
        >
          {showImage ? (
            <img
              src={avatarUrl}
              alt={name}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <span>{getInitials(name)}</span>
          )}
        </div>

        {presence && (
          <span
            title={PRESENCE_LABEL[presence]}
            aria-label={PRESENCE_LABEL[presence]}
            className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-[#0b0f1a] ${PRESENCE_COLOR[presence]}`}
          />
        )}

        {muted && (
          <span
            title="Mikrofon Kapali"
            aria-label="Mikrofon Kapali"
            className="absolute -right-1 -bottom-1 flex h-4 w-4 items-center justify-center rounded-full border border-[#0b0f1a] bg-rose-600 text-white"
          >
            <MicOff className="h-2.5 w-2.5" />
          </span>
        )}
      </div>
    );
  }
);

Avatar.displayName = 'Avatar';
