import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  authenticateWsHandshake,
  type AuthedRequest,
  clearSessionCookie,
  createWsTicket,
  generateInviteCode,
  hashPassword,
  issueSessionCookie,
  requireAdmin,
  requireAuth,
  sanitizeAvatarUrl,
  verifyCsrfForMutations,
  verifyPassword,
} from './server/auth.ts';
import {
  canonicalDmChannelId,
  createAdminAtomic,
  createInvite,
  deleteInvite,
  getChannelById,
  getMemberCount,
  getSquadSettings,
  getUserById,
  getUserByUsername,
  hasAdminAccount,
  insertMessage,
  listAllUsers,
  listChannels,
  listInvites,
  listMessagesForChannel,
  MAX_SQUAD_MEMBERS,
  parseDmParticipants,
  registerWithInviteAtomic,
  removeMember,
  setUserStatus,
  toggleReaction,
  updateSquadSettings,
  updateUserProfile,
} from './server/db.ts';
import type { PresenceStatus, SquadUser, VoiceParticipant } from './src/types/app.ts';

dotenv.config();

const attempts = new Map<string, { count: number; expires: number }>();
const requireRoomCode: express.RequestHandler = (req, res, next) => {
  const now = Date.now();
  const ip = req.ip || 'unknown';
  for (const [key, entry] of attempts) {
    if (entry.expires <= now) attempts.delete(key);
  }
  const window = attempts.get(ip) ?? { count: 0, expires: now + 60000 };
  attempts.set(ip, window);
  if (++window.count > 20) {
    res.status(429).json({ error: 'Bir dakika sonra yeniden dene.' });
    return;
  }
  const founder = req.path.endsWith('/setup-admin');
  const expected = founder ? process.env.AZ_SETUP_CODE : process.env.AZ_ROOM_CODE;
  if (!expected || (founder && (expected.length < 12 || expected === process.env.AZ_ROOM_CODE))) {
    res.status(503).json({ error: 'Sunucu erişim kodu yapılandırılmadı.' });
    return;
  }
  if (req.body?.roomCode !== expected) {
    res.status(401).json({ error: 'Erişim kodu geçersiz.' });
    return;
  }
  next();
};

const PORT = Number(process.env.PORT) || 3000;
const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,24}$/;

interface ClientSocket extends WebSocket {
  userId?: string;
  isAlive?: boolean;
}

const clientsByUserId = new Map<string, Set<ClientSocket>>();
const userPresenceOverride = new Map<string, PresenceStatus>();
const voiceParticipants = new Map<string, VoiceParticipant>();

function getLivePresence(userId: string): PresenceStatus {
  const sockets = clientsByUserId.get(userId);
  if (!sockets || sockets.size === 0) return 'offline';
  return userPresenceOverride.get(userId) ?? 'online';
}

function getUsersWithLivePresence(): SquadUser[] {
  return listAllUsers().map((u) => ({
    ...u,
    presence: u.status === 'active' ? getLivePresence(u.id) : 'offline',
  }));
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastAll(payload: unknown): void {
  const encoded = JSON.stringify(payload);
  for (const sockets of clientsByUserId.values()) {
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(encoded);
      }
    }
  }
}

function broadcastToUsers(userIds: string[], payload: unknown): void {
  const encoded = JSON.stringify(payload);
  for (const uid of userIds) {
    const sockets = clientsByUserId.get(uid);
    if (!sockets) continue;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(encoded);
      }
    }
  }
}

function disconnectUserSockets(userId: string, reason: string): void {
  const sockets = clientsByUserId.get(userId);
  if (sockets) {
    for (const sock of sockets) {
      sendJson(sock, { type: 'session:revoked', reason });
      sock.close(4001, reason);
    }
    clientsByUserId.delete(userId);
  }
  if (voiceParticipants.delete(userId)) {
    broadcastAll({ type: 'voice:state', participants: Array.from(voiceParticipants.values()) });
  }
  broadcastAll({ type: 'presence:update', userId, presence: 'offline' });
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());
  app.use('/api', verifyCsrfForMutations);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, maxMembers: MAX_SQUAD_MEMBERS });
  });

  // Public auth bootstrap state (no sensitive user details leaked)
  app.get('/api/auth/bootstrap', (_req, res) => {
    const squad = getSquadSettings();
    res.json({
      hasAdmin: hasAdminAccount(),
      memberCount: getMemberCount(),
      maxMembers: MAX_SQUAD_MEMBERS,
      squadName: squad.squadName,
      tagline: squad.tagline,
    });
  });

  // First-run Founder Admin bootstrap (atomically locks önce first admin exists)
  app.post('/api/auth/setup-admin', requireRoomCode, (req, res) => {
    try {
      const { username, displayName, password, avatarUrl } = req.body ?? {};
      const cleanUser = typeof username === 'string' ? username.trim() : '';
      const cleanDisplay = typeof displayName === 'string' ? displayName.trim() : cleanUser;
      const rawPassword = typeof password === 'string' ? password : '';

      if (!USERNAME_REGEX.test(cleanUser)) {
        res.status(400).json({ error: 'Kullanıcı adı 3-24 karakter arasında ve harf/rakam/._- içermelidir.' });
        return;
      }
      if (cleanDisplay.length < 2 || cleanDisplay.length > 32) {
        res.status(400).json({ error: 'Görünen ad 2-32 karakter arasında olmalıdır.' });
        return;
      }
      if (rawPassword.length < 6 || rawPassword.length > 128) {
        res.status(400).json({ error: 'Şifre en az 6 karakter olmalıdır.' });
        return;
      }

      const safeAvatar = sanitizeAvatarUrl(typeof avatarUrl === 'string' ? avatarUrl : '');
      const user = createAdminAtomic({
        id: `usr-${crypto.randomUUID()}`,
        username: cleanUser,
        displayName: cleanDisplay,
        passwordHash: hashPassword(rawPassword),
        avatarUrl: safeAvatar,
      });

      issueSessionCookie(res, user.id);
      res.status(201).json({ user });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'ADMIN_ALREADY_EXISTS') {
        res.status(409).json({ error: 'Kurucu yönetici hesabı zaten oluşturulmuş.' });
        return;
      }
      if (msg === 'SQUAD_FULL') {
        res.status(403).json({ error: 'Takım kontenjanı dolu (maksimum 10 üye).' });
        return;
      }
      res.status(500).json({ error: 'Kurucu hesabı oluşturulurken hata oluştu.' });
    }
  });

  // Standard login
  app.post('/api/auth/login', requireRoomCode, (req, res) => {
    const { username, password } = req.body ?? {};
    const cleanUser = typeof username === 'string' ? username.trim() : '';
    const rawPassword = typeof password === 'string' ? password : '';
    if (!cleanUser || !rawPassword) {
      res.status(400).json({ error: 'Kullanıcı adı ve şifre gereklidir.' });
      return;
    }

    const found = getUserByUsername(cleanUser);
    if (!found || !verifyPassword(rawPassword, found.passwordHash)) {
      res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
      return;
    }
    if (found.status !== 'active') {
      res.status(403).json({ error: 'Hesabınız yönetici tarafından devre dışı bırakıldı.' });
      return;
    }

    issueSessionCookie(res, found.id);
    const { passwordHash: _ignored, ...safeUser } = found;
    res.json({ user: { ...safeUser, presence: 'online' } });
  });

  // Room or invite registration (server enforces max 10 users atomically)
  app.post('/api/auth/register-invite', requireRoomCode, (req, res) => {
    try {
      const { inviteCode, username, displayName, password, avatarUrl } = req.body ?? {};
      const cleanCode = typeof inviteCode === 'string' ? inviteCode.trim().toUpperCase() : '';
      const cleanUser = typeof username === 'string' ? username.trim() : '';
      const cleanDisplay = typeof displayName === 'string' ? displayName.trim() : cleanUser;
      const rawPassword = typeof password === 'string' ? password : '';


      if (!USERNAME_REGEX.test(cleanUser)) {
        res.status(400).json({ error: 'Kullanıcı adı 3-24 karakter arasında ve harf/rakam/._- içermelidir.' });
        return;
      }
      if (cleanDisplay.length < 2 || cleanDisplay.length > 32) {
        res.status(400).json({ error: 'Görünen ad 2-32 karakter arasında olmalıdır.' });
        return;
      }
      if (rawPassword.length < 6 || rawPassword.length > 128) {
        res.status(400).json({ error: 'Şifre en az 6 karakter olmalıdır.' });
        return;
      }

      const safeAvatar = sanitizeAvatarUrl(typeof avatarUrl === 'string' ? avatarUrl : '');
      const user = registerWithInviteAtomic({
        id: `usr-${crypto.randomUUID()}`,
        username: cleanUser,
        displayName: cleanDisplay,
        passwordHash: hashPassword(rawPassword),
        avatarUrl: safeAvatar,
        inviteCode: cleanCode || null,
      });

      issueSessionCookie(res, user.id);
      broadcastAll({ type: 'workspace:updated' });
      res.status(201).json({ user });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'SQUAD_FULL') {
        res.status(403).json({ error: 'Takım kontenjanı dolu (maksimum 10 üye).' });
        return;
      }
      if (msg === 'INVITE_INVALID') {
        res.status(404).json({ error: 'Geçersiz davet kodu.' });
        return;
      }
      if (msg === 'INVITE_USED') {
        res.status(409).json({ error: 'Bu davet kodu daha önce kullanılmış.' });
        return;
      }
      if (msg === 'INVITE_EXPIRED') {
        res.status(410).json({ error: 'Davet kodunun süresi dolmuş.' });
        return;
      }
      if (msg === 'USERNAME_TAKEN') {
        res.status(409).json({ error: 'Bu kullanıcı adı zaten kullanılıyor.' });
        return;
      }
      res.status(500).json({ error: 'Kayıt sırasında beklenmeyen bir hata oluştu.' });
    }
  });

  // Session verification
  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: { ...req.user!, presence: getLivePresence(req.user!.id) } });
  });

  // Safe logout / window-close termination
  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Short-lived WebSocket connection ticket
  app.post('/api/auth/ws-ticket', requireAuth, (req: AuthedRequest, res) => {
    const ticket = createWsTicket(req.user!.id);
    res.json({ ticket });
  });

  // Full workspace bootstrap for authenticated squad members
  app.get('/api/workspace', requireAuth, (_req: AuthedRequest, res) => {
    res.json({
      squad: getSquadSettings(),
      channels: listChannels(),
      users: getUsersWithLivePresence(),
      voiceParticipants: Array.from(voiceParticipants.values()),
    });
  });

  // Update own profile
  app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    const { displayName, avatarUrl } = req.body ?? {};
    const cleanDisplay = typeof displayName === 'string' ? displayName.trim() : '';
    if (cleanDisplay.length < 2 || cleanDisplay.length > 32) {
      res.status(400).json({ error: 'Görünen ad 2-32 karakter arasında olmalıdır.' });
      return;
    }
    const safeAvatar =
      typeof avatarUrl === 'string' ? sanitizeAvatarUrl(avatarUrl) : req.user!.avatarUrl;

    const updated = updateUserProfile(req.user!.id, cleanDisplay, safeAvatar);
    if (!updated) {
      res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
      return;
    }
    const vp = voiceParticipants.get(req.user!.id);
    if (vp) {
      vp.displayName = updated.displayName;
      vp.avatarUrl = updated.avatarUrl;
      broadcastAll({ type: 'voice:state', participants: Array.from(voiceParticipants.values()) });
    }
    broadcastAll({ type: 'workspace:updated' });
    res.json({ user: { ...updated, presence: getLivePresence(updated.id) } });
  });

  // Fetch messages for a text channel or authorized DM
  app.get('/api/messages/:channelId', requireAuth, (req: AuthedRequest, res) => {
    const channelId = String(req.params.channelId);
    const dmUsers = parseDmParticipants(channelId);
    if (dmUsers) {
      if (!dmUsers.includes(req.user!.id)) {
        res.status(403).json({ error: 'Bu özel mesaj kanalına erişim yetkiniz yok.' });
        return;
      }
      const canonical = canonicalDmChannelId(dmUsers[0], dmUsers[1]);
      res.json({ messages: listMessagesForChannel(canonical) });
      return;
    }

    const ch = getChannelById(channelId);
    if (!ch || ch.type !== 'text') {
      res.status(404).json({ error: 'Metin kanalı bulunamadı.' });
      return;
    }
    res.json({ messages: listMessagesForChannel(channelId) });
  });

  // Send a message to a text channel or authorized DM
  app.post('/api/messages/:channelId', requireAuth, (req: AuthedRequest, res) => {
    const rawChannelId = String(req.params.channelId);
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content || content.length > 2000) {
      res.status(400).json({ error: 'Mesaj 1-2000 karakter arasında olmalıdır.' });
      return;
    }

    const dmUsers = parseDmParticipants(rawChannelId);
    if (dmUsers) {
      if (!dmUsers.includes(req.user!.id)) {
        res.status(403).json({ error: 'Bu özel mesaj kanalına mesaj gönderemezsiniz.' });
        return;
      }
      const targetId = dmUsers[0] === req.user!.id ? dmUsers[1] : dmUsers[0];
      const targetUser = getUserById(targetId);
      if (!targetUser || targetUser.status !== 'active') {
        res.status(404).json({ error: 'Alıcı üye aktif değil.' });
        return;
      }
      const canonical = canonicalDmChannelId(dmUsers[0], dmUsers[1]);
      const message = insertMessage({
        id: `msg-${crypto.randomUUID()}`,
        channelId: canonical,
        senderId: req.user!.id,
        content,
        createdAt: Date.now(),
      });
      broadcastToUsers([dmUsers[0], dmUsers[1]], { type: 'message:created', message });
      res.status(201).json({ message });
      return;
    }

    const ch = getChannelById(rawChannelId);
    if (!ch || ch.type !== 'text') {
      res.status(404).json({ error: 'Metin kanalı bulunamadı.' });
      return;
    }

    const message = insertMessage({
      id: `msg-${crypto.randomUUID()}`,
      channelId: ch.id,
      senderId: req.user!.id,
      content,
      createdAt: Date.now(),
    });
    broadcastAll({ type: 'message:created', message });
    res.status(201).json({ message });
  });

  // Toggle emoji reaction
  app.post('/api/messages/:messageId/reactions', requireAuth, (req: AuthedRequest, res) => {
    const messageId = String(req.params.messageId);
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '';
    if (!emoji || emoji.length > 16) {
      res.status(400).json({ error: 'Geçersiz emoji.' });
      return;
    }

    const result = toggleReaction(messageId, emoji, req.user!.id);
    if (!result) {
      res.status(404).json({ error: 'Mesaj bulunamadı.' });
      return;
    }

    const dmUsers = parseDmParticipants(result.channelId);
    if (dmUsers) {
      if (!dmUsers.includes(req.user!.id)) {
        res.status(403).json({ error: 'Yetkisiz işlem.' });
        return;
      }
      broadcastToUsers(dmUsers, {
        type: 'reaction:updated',
        messageId,
        channelId: result.channelId,
        reactions: result.reactions,
      });
    } else {
      broadcastAll({
        type: 'reaction:updated',
        messageId,
        channelId: result.channelId,
        reactions: result.reactions,
      });
    }

    res.json({ messageId, reactions: result.reactions });
  });

  // Admin: list invites
  app.get('/api/admin/invites', requireAuth, requireAdmin, (_req, res) => {
    res.json({ invites: listInvites() });
  });

  // Admin: generate single-use invite (blocks if squad already at 10 members)
  app.post('/api/admin/invites', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    if (getMemberCount() >= MAX_SQUAD_MEMBERS) {
      res.status(403).json({ error: 'Takım zaten maksimum 10 üyeye ulaşmış durumda.' });
      return;
    }
    const invite = createInvite(generateInviteCode(), req.user!.id, 72);
    res.status(201).json({ invite });
  });

  // Admin: revoke unused invite
  app.delete('/api/admin/invites/:code', requireAuth, requireAdmin, (req, res) => {
    const ok = deleteInvite(String(req.params.code));
    if (!ok) {
      res.status(404).json({ error: 'Kullanılmamış davet kodu bulunamadı.' });
      return;
    }
    res.json({ ok: true });
  });

  // Admin: disable or reactivate a squad member
  app.patch('/api/admin/users/:userId/status', requireAuth, requireAdmin, (req, res) => {
    const userId = String(req.params.userId);
    const status = req.body?.status === 'disabled' ? 'disabled' : req.body?.status === 'active' ? 'active' : null;
    if (!status) {
      res.status(400).json({ error: 'Geçersiz durum değeri.' });
      return;
    }
    const ok = setUserStatus(userId, status);
    if (!ok) {
      res.status(400).json({ error: 'Kullanıcı güncellenemedi (yönetici devre dışı bırakılamaz).' });
      return;
    }
    if (status === 'disabled') {
      disconnectUserSockets(userId, 'Hesabınız yönetici tarafından devre dışı bırakıldı.');
    }
    broadcastAll({ type: 'workspace:updated' });
    res.json({ ok: true });
  });

  // Admin: remove a squad member (frees up one of the 10 slots)
  app.delete('/api/admin/users/:userId', requireAuth, requireAdmin, (req, res) => {
    const userId = String(req.params.userId);
    const ok = removeMember(userId);
    if (!ok) {
      res.status(400).json({ error: 'Üye silinemedi (kurucu yönetici silinemez).' });
      return;
    }
    disconnectUserSockets(userId, 'Takımdan çıkarıldınız.');
    broadcastAll({ type: 'workspace:updated' });
    res.json({ ok: true });
  });

  // Admin: update squad name, tagline, and rules
  app.patch('/api/admin/squad', requireAuth, requireAdmin, (req, res) => {
    const squadName = typeof req.body?.squadName === 'string' ? req.body.squadName.trim() : '';
    const tagline = typeof req.body?.tagline === 'string' ? req.body.tagline.trim() : '';
    const rules = typeof req.body?.rules === 'string' ? req.body.rules.trim() : '';

    if (squadName.length < 2 || squadName.length > 40) {
      res.status(400).json({ error: 'Takım adı 2-40 karakter arasında olmalıdır.' });
      return;
    }
    if (tagline.length > 100 || rules.length > 500) {
      res.status(400).json({ error: 'Slogan veya kurallar metni çok uzun.' });
      return;
    }

    const updated = updateSquadSettings(squadName, tagline, rules);
    broadcastAll({ type: 'workspace:updated' });
    res.json({ squad: updated });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  // Vite dev middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
        ws: {
          server,
          path: '/vite-hmr',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.on('upgrade', (request, socket, head) => {
    const parsed = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (parsed.pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else if (process.env.NODE_ENV === 'production') {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: ClientSocket, req) => {
    const parsedUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const ticket = parsedUrl.searchParams.get('ticket');
    const user = authenticateWsHandshake(req.headers.cookie, ticket);

    if (!user) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    ws.userId = user.id;
    ws.isAlive = true;

    let set = clientsByUserId.get(user.id);
    if (!set) {
      set = new Set();
      clientsByUserId.set(user.id, set);
    }
    set.add(ws);

    sendJson(ws, {
      type: 'init',
      voiceParticipants: Array.from(voiceParticipants.values()),
    });

    broadcastAll({
      type: 'presence:update',
      userId: user.id,
      presence: getLivePresence(user.id),
    });

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      // Re-verify active user status on control messages
      const latestUser = getUserById(user.id);
      if (!latestUser || latestUser.status !== 'active') {
        disconnectUserSockets(user.id, 'Hesap devre dışı.');
        return;
      }

      const type = String(msg.type || '');

      if (type === 'presence:set') {
        const status = msg.presence === 'idle' ? 'idle' : 'online';
        userPresenceOverride.set(user.id, status);
        broadcastAll({ type: 'presence:update', userId: user.id, presence: status });
        return;
      }

      if (type === 'voice:join') {
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : 'ana-ses-odasi';
        const room = getChannelById(roomId);
        if (!room || room.type !== 'voice') return;

        const membersInRoom = Array.from(voiceParticipants.values()).filter(
          (p) => p.roomId === roomId && p.userId !== user.id
        );
        if (membersInRoom.length >= MAX_SQUAD_MEMBERS) {
          sendJson(ws, { type: 'voice:error', error: 'Ses odası maksimum 10 kişi kapasitesine ulaştı.' });
          return;
        }

        const participant: VoiceParticipant = {
          userId: latestUser.id,
          displayName: latestUser.displayName,
          avatarUrl: latestUser.avatarUrl,
          roomId,
          muted: Boolean(msg.muted),
          deafened: Boolean(msg.deafened),
          speaking: false,
        };
        voiceParticipants.set(latestUser.id, participant);
        broadcastAll({ type: 'voice:state', participants: Array.from(voiceParticipants.values()) });
        return;
      }

      if (type === 'voice:leave') {
        if (voiceParticipants.delete(user.id)) {
          broadcastAll({ type: 'voice:state', participants: Array.from(voiceParticipants.values()) });
        }
        return;
      }

      if (type === 'voice:update-state') {
        const current = voiceParticipants.get(user.id);
        if (!current) return;
        if (typeof msg.muted === 'boolean') current.muted = msg.muted;
        if (typeof msg.deafened === 'boolean') current.deafened = msg.deafened;
        if (typeof msg.speaking === 'boolean') current.speaking = msg.speaking;
        broadcastAll({ type: 'voice:state', participants: Array.from(voiceParticipants.values()) });
        return;
      }

      if (type === 'voice:signal') {
        const targetUserId = typeof msg.targetUserId === 'string' ? msg.targetUserId : '';
        if (!targetUserId || targetUserId === user.id) return;
        const senderVoice = voiceParticipants.get(user.id);
        const targetVoice = voiceParticipants.get(targetUserId);
        if (!senderVoice || !targetVoice || senderVoice.roomId !== targetVoice.roomId) {
          return;
        }
        broadcastToUsers([targetUserId], {
          type: 'voice:signal',
          fromUserId: user.id,
          signalType: msg.signalType,
          payload: msg.payload,
        });
      }
    });

    ws.on('close', () => {
      const userSockets = clientsByUserId.get(user.id);
      if (userSockets) {
        userSockets.delete(ws);
        if (userSockets.size === 0) {
          clientsByUserId.delete(user.id);
          userPresenceOverride.delete(user.id);
          if (voiceParticipants.delete(user.id)) {
            broadcastAll({ type: 'voice:state', participants: Array.from(voiceParticipants.values()) });
          }
          broadcastAll({ type: 'presence:update', userId: user.id, presence: 'offline' });
        }
      }
    });
  });

  // Heartbeat to prune dead sockets
  const heartbeat = setInterval(() => {
    for (const sock of wss.clients as Set<ClientSocket>) {
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, 30_000);

  wss.on('close', () => clearInterval(heartbeat));

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ALCATRAZ ZONE server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ALCATRAZ ZONE server:', err);
  process.exit(1);
});
