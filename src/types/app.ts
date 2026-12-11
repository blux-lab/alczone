export type UserRole = 'admin' | 'member';
export type UserStatus = 'active' | 'disabled';
export type PresenceStatus = 'online' | 'idle' | 'offline';
export type ChannelType = 'text' | 'voice';

export interface SquadUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  avatarUrl: string;
  presence: PresenceStatus;
  createdAt: number;
}

export interface Channel {
  id: string;
  name: string;
  type: ChannelType;
  description: string;
  position: number;
}

export interface MessageReaction {
  emoji: string;
  userIds: string[];
}

export interface ChatMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  senderRole: UserRole;
  content: string;
  createdAt: number;
  reactions: MessageReaction[];
}

export interface InviteCode {
  code: string;
  createdBy: string;
  createdAt: number;
  expiresAt: number;
  usedBy: string | null;
  usedAt: number | null;
}

export interface SquadSettings {
  squadName: string;
  tagline: string;
  rules: string;
  maxMembers: number;
}

export interface VoiceParticipant {
  userId: string;
  displayName: string;
  avatarUrl: string;
  roomId: string;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
}

export interface AuthBootstrapState {
  hasAdmin: boolean;
  memberCount: number;
  maxMembers: number;
  squadName: string;
  tagline: string;
}

export interface AudioPreferences {
  inputDeviceId: string;
  outputDeviceId: string;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  noiseGateEnabled: boolean;
  autoSensitivity: boolean;
  sensitivityThreshold: number; // 0..100
  pushToTalk: boolean;
  pushToTalkKey: string; // e.g. 'Space', 'KeyV', 'AltLeft'
  notifySounds: boolean;
  animationsEnabled: boolean;
  compactMode: boolean;
  accentHue: 'purple' | 'blue' | 'pink';
}
