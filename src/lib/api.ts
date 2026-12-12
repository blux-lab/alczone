import type {
  AuthBootstrapState,
  ChatMessage,
  InviteCode,
  MessageReaction,
  SquadSettings,
  SquadUser,
  UserStatus,
  VoiceParticipant,
} from '../types/app';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'ALCATRAZ-ZONE');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : 'Sunucu istegi basarisiz oldu.',
      res.status
    );
  }
  return data as T;
}

export const api = {
  getBootstrap: () => request<AuthBootstrapState>('/api/auth/bootstrap'),

  setupAdmin: (payload: {
    username: string;
    displayName: string;
    password: string; roomCode: string;
    avatarUrl?: string;
  }) =>
    request<{ user: SquadUser }>('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { username: string; password: string; roomCode: string }) =>
    request<{ user: SquadUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  registerInvite: (payload: {
    inviteCode: string;
    username: string;
    displayName: string;
    password: string; roomCode: string;
    avatarUrl?: string;
  }) =>
    request<{ user: SquadUser }>('/api/auth/register-invite', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMe: () => request<{ user: SquadUser }>('/api/auth/me'),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getWsTicket: () => request<{ ticket: string }>('/api/auth/ws-ticket', { method: 'POST' }),

  getWorkspace: () =>
    request<{
      squad: SquadSettings;
      channels: Array<{
        id: string;
        name: string;
        type: 'text' | 'voice';
        description: string;
        position: number;
      }>;
      users: SquadUser[];
      voiceParticipants: VoiceParticipant[];
    }>('/api/workspace'),

  updateProfile: (payload: { displayName: string; avatarUrl: string }) =>
    request<{ user: SquadUser }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getMessages: (channelId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/messages/${encodeURIComponent(channelId)}`),

  sendMessage: (channelId: string, content: string) =>
    request<{ message: ChatMessage }>(`/api/messages/${encodeURIComponent(channelId)}`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  toggleReaction: (messageId: string, emoji: string) =>
    request<{ messageId: string; reactions: MessageReaction[] }>(
      `/api/messages/${encodeURIComponent(messageId)}/reactions`,
      {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      }
    ),

  admin: {
    listInvites: () => request<{ invites: InviteCode[] }>('/api/admin/invites'),
    createInvite: () => request<{ invite: InviteCode }>('/api/admin/invites', { method: 'POST' }),
    deleteInvite: (code: string) =>
      request<{ ok: boolean }>(`/api/admin/invites/${encodeURIComponent(code)}`, {
        method: 'DELETE',
      }),
    setUserStatus: (userId: string, status: UserStatus) =>
      request<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    removeUser: (userId: string) =>
      request<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
      }),
    updateSquad: (payload: { squadName: string; tagline: string; rules: string }) =>
      request<{ squad: SquadSettings }>('/api/admin/squad', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
  },
};
