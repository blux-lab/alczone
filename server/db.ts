import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  Channel,
  ChatMessage,
  InviteCode,
  MessageReaction,
  SquadSettings,
  SquadUser,
  UserRole,
  UserStatus,
} from '../src/types/app.ts';

export const MAX_SQUAD_MEMBERS = 10;

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(DATA_DIR, 'alcatraz.db');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS squad_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    squad_name TEXT NOT NULL,
    tagline TEXT NOT NULL,
    rules TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    avatar_url TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS invites (
    code TEXT PRIMARY KEY,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_by TEXT,
    used_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('text', 'voice')),
    description TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_channel_time ON messages(channel_id, created_at);

  CREATE TABLE IF NOT EXISTS message_reactions (
    message_id TEXT NOT NULL,
    emoji TEXT NOT NULL,
    user_id TEXT NOT NULL,
    PRIMARY KEY (message_id, emoji, user_id),
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// Seed initial squad settings & default channels if absent
const now = Date.now();
const settingsRow = db.prepare('SELECT id FROM squad_settings WHERE id = 1').get();
if (!settingsRow) {
  db.prepare(
    'INSERT INTO squad_settings (id, squad_name, tagline, rules, updated_at) VALUES (1, ?, ?, ?, ?)'
  ).run(
    'ALCATRAZ ZONE',
    'YOUR TEAM. YOUR ZONE. YOUR RULES.',
    'Maksimum 10 özel üye. Oda kodunu ekip içinde tut. Ses odasında net ve saygılı iletişim esastır.',
    now
  );
}

// Update only untouched defaults on existing installations.
db.prepare('UPDATE squad_settings SET rules = ? WHERE id = 1 AND rules = ?')
  .run('Maksimum 10 özel üye. Oda kodunu ekip içinde tut. Ses odasında net ve saygılı iletişim esastır.', 'Maksimum 5 ozel uye. Davetsiz erisim yasaktir. Ses odasinda net ve saygili iletisim esastir.');
db.prepare('UPDATE channels SET name = ?, description = ? WHERE id = ? AND name = ? AND description = ?')
  .run('genel-sohbet', 'Takım ana sohbet ve koordinasyon kanalı', 'genel-sohbet', 'genel-sohbet', 'Takim ana sohbet ve koordinasyon kanali');
db.prepare('UPDATE channels SET name = ?, description = ? WHERE id = ? AND name = ? AND description = ?')
  .run('taktik-odasi', 'Oyun stratejileri, kadro ve maç notları', 'taktik-odasi', 'taktik-odasi', 'Oyun stratejileri, kadro ve mac notlari');
db.prepare('UPDATE channels SET name = ?, description = ? WHERE id = ? AND name = ? AND description = ?')
  .run('duyurular', 'Kurucu duyuruları ve ekip kuralları', 'duyurular', 'duyurular', 'Kurucu duyurulari ve ekip kurallari');
db.prepare('UPDATE channels SET name = ?, description = ? WHERE id = ? AND name = ? AND description = ?')
  .run('Ana Ses Odası', 'Takım sesli iletişim odası (Maks. 10 Kişi)', 'ana-ses-odasi', 'Ana Ses Odasi', 'Takim sesli iletisim odasi (Maks. 5 Kisi)');
db.prepare('UPDATE channels SET name = ?, description = ? WHERE id = ? AND name = ? AND description = ?')
  .run('Taktik Ses', 'Özel strateji ve maç ses odası', 'taktik-ses', 'Taktik Ses', 'Ozel strateji ve mac ses odasi');

const channelCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM channels').get() as { cnt: number };
if (Number(channelCountRow.cnt) === 0) {
  const insertChannel = db.prepare(
    'INSERT INTO channels (id, name, type, description, position) VALUES (?, ?, ?, ?, ?)'
  );
  insertChannel.run('genel-sohbet', 'genel-sohbet', 'text', 'Takım ana sohbet ve koordinasyon kanalı', 1);
  insertChannel.run('taktik-odasi', 'taktik-odasi', 'text', 'Oyun stratejileri, kadro ve maç notları', 2);
  insertChannel.run('duyurular', 'duyurular', 'text', 'Kurucu duyuruları ve ekip kuralları', 3);
  insertChannel.run('ana-ses-odasi', 'Ana Ses Odası', 'voice', 'Takım sesli iletişim odası (Maks. 10 Kişi)', 4);
  insertChannel.run('taktik-ses', 'Taktik Ses', 'voice', 'Özel strateji ve maç ses odası', 5);
}

export function getSquadSettings(): SquadSettings {
  const row = db.prepare('SELECT squad_name, tagline, rules FROM squad_settings WHERE id = 1').get() as {
    squad_name: string;
    tagline: string;
    rules: string;
  };
  return {
    squadName: row.squad_name,
    tagline: row.tagline,
    rules: row.rules,
    maxMembers: MAX_SQUAD_MEMBERS,
  };
}

export function updateSquadSettings(squadName: string, tagline: string, rules: string): SquadSettings {
  db.prepare(
    'UPDATE squad_settings SET squad_name = ?, tagline = ?, rules = ?, updated_at = ? WHERE id = 1'
  ).run(squadName, tagline, rules, Date.now());
  return getSquadSettings();
}

export function hasAdminAccount(): boolean {
  const row = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  return Boolean(row);
}

export function getMemberCount(): number {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  return Number(row.cnt);
}

export function getUserById(id: string): (SquadUser & { passwordHash: string }) | null {
  const row = db
    .prepare(
      'SELECT id, username, display_name, password_hash, role, status, avatar_url, created_at FROM users WHERE id = ?'
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    passwordHash: String(row.password_hash),
    role: row.role as UserRole,
    status: row.status as UserStatus,
    avatarUrl: String(row.avatar_url),
    presence: 'offline',
    createdAt: Number(row.created_at),
  };
}

export function getUserByUsername(username: string): (SquadUser & { passwordHash: string }) | null {
  const row = db
    .prepare(
      'SELECT id, username, display_name, password_hash, role, status, avatar_url, created_at FROM users WHERE lower(username) = lower(?)'
    )
    .get(username) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    passwordHash: String(row.password_hash),
    role: row.role as UserRole,
    status: row.status as UserStatus,
    avatarUrl: String(row.avatar_url),
    presence: 'offline',
    createdAt: Number(row.created_at),
  };
}

export function listAllUsers(): SquadUser[] {
  const rows = db
    .prepare(
      'SELECT id, username, display_name, role, status, avatar_url, created_at FROM users ORDER BY CASE WHEN role = \'admin\' THEN 0 ELSE 1 END, created_at ASC'
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    role: row.role as UserRole,
    status: row.status as UserStatus,
    avatarUrl: String(row.avatar_url),
    presence: 'offline',
    createdAt: Number(row.created_at),
  }));
}

export function createAdminAtomic(params: {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  avatarUrl: string;
}): SquadUser {
  db.exec('BEGIN IMMEDIATE');
  try {
    const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
    if (existingAdmin) {
      throw new Error('ADMIN_ALREADY_EXISTS');
    }
    const count = getMemberCount();
    if (count >= MAX_SQUAD_MEMBERS) {
      throw new Error('SQUAD_FULL');
    }
    const existingUsername = db
      .prepare('SELECT id FROM users WHERE lower(username) = lower(?)')
      .get(params.username);
    if (existingUsername) {
      throw new Error('USERNAME_TAKEN');
    }
    const createdAt = Date.now();
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, role, status, avatar_url, created_at) VALUES (?, ?, ?, ?, 'admin', 'active', ?, ?)"
    ).run(params.id, params.username, params.displayName, params.passwordHash, params.avatarUrl, createdAt);

    // Post a clean welcome system-like announcement from founder if announcements channel is empty
    const msgCount = db
      .prepare("SELECT COUNT(*) AS cnt FROM messages WHERE channel_id = 'duyurular'")
      .get() as { cnt: number };
    if (Number(msgCount.cnt) === 0) {
      db.prepare(
        'INSERT INTO messages (id, channel_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(
        `msg-${createdAt}-welcome`,
        'duyurular',
        params.id,
        'ALCATRAZ ZONE kuruldu. Maksimum 10 özel üye kontenjanı aktif — davet kodları Yönetici Panelinden oluşturulabilir.',
        createdAt
      );
    }

    db.exec('COMMIT');
    return {
      id: params.id,
      username: params.username,
      displayName: params.displayName,
      role: 'admin',
      status: 'active',
      avatarUrl: params.avatarUrl,
      presence: 'online',
      createdAt,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function registerWithInviteAtomic(params: {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  avatarUrl: string;
  inviteCode: string | null;
}): SquadUser {
  db.exec('BEGIN IMMEDIATE');
  try {
    const count = getMemberCount();
    if (count >= MAX_SQUAD_MEMBERS) {
      throw new Error('SQUAD_FULL');
    }
    if (params.inviteCode !== null) {
      const invite = db
        .prepare('SELECT code, expires_at, used_by FROM invites WHERE upper(code) = upper(?)')
        .get(params.inviteCode) as { code: string; expires_at: number; used_by: string | null } | undefined;
  
      if (!invite) {
        throw new Error('INVITE_INVALID');
      }
      if (invite.used_by) {
        throw new Error('INVITE_USED');
      }
      if (Number(invite.expires_at) < Date.now()) {
        throw new Error('INVITE_EXPIRED');
      }
    }

    const existingUsername = db
      .prepare('SELECT id FROM users WHERE lower(username) = lower(?)')
      .get(params.username);
    if (existingUsername) {
      throw new Error('USERNAME_TAKEN');
    }

    const createdAt = Date.now();
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, role, status, avatar_url, created_at) VALUES (?, ?, ?, ?, 'member', 'active', ?, ?)"
    ).run(params.id, params.username, params.displayName, params.passwordHash, params.avatarUrl, createdAt);

    if (params.inviteCode !== null) {
      db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?').run(
        params.id,
        createdAt,
        params.inviteCode
      );
    }

    db.exec('COMMIT');
    return {
      id: params.id,
      username: params.username,
      displayName: params.displayName,
      role: 'member',
      status: 'active',
      avatarUrl: params.avatarUrl,
      presence: 'online',
      createdAt,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function listChannels(): Channel[] {
  const rows = db
    .prepare('SELECT id, name, type, description, position FROM channels ORDER BY position ASC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    type: row.type as 'text' | 'voice',
    description: String(row.description),
    position: Number(row.position),
  }));
}

export function getChannelById(channelId: string): Channel | null {
  const row = db
    .prepare('SELECT id, name, type, description, position FROM channels WHERE id = ?')
    .get(channelId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    name: String(row.name),
    type: row.type as 'text' | 'voice',
    description: String(row.description),
    position: Number(row.position),
  };
}

export function canonicalDmChannelId(userA: string, userB: string): string {
  return userA < userB ? `dm:${userA}:${userB}` : `dm:${userB}:${userA}`;
}

export function parseDmParticipants(channelId: string): [string, string] | null {
  if (!channelId.startsWith('dm:')) return null;
  const parts = channelId.split(':');
  if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
  return [parts[1], parts[2]];
}

export function listMessagesForChannel(channelId: string, limit = 100): ChatMessage[] {
  const rows = db
    .prepare(
      `SELECT m.id, m.channel_id, m.sender_id, m.content, m.created_at,
              COALESCE(u.display_name, 'Silinmiş Üye') AS sender_name,
              COALESCE(u.avatar_url, '') AS sender_avatar,
              COALESCE(u.role, 'member') AS sender_role
       FROM messages m
       LEFT JOIN users u ON u.id = m.sender_id
       WHERE m.channel_id = ?
       ORDER BY m.created_at ASC
       LIMIT ?`
    )
    .all(channelId, limit) as Array<Record<string, unknown>>;

  if (rows.length === 0) return [];

  const msgIds = rows.map((r) => String(r.id));
  const placeholders = msgIds.map(() => '?').join(',');
  const reactionRows = db
    .prepare(
      `SELECT message_id, emoji, user_id FROM message_reactions WHERE message_id IN (${placeholders})`
    )
    .all(...msgIds) as Array<{ message_id: string; emoji: string; user_id: string }>;

  const reactionsByMessage = new Map<string, Map<string, string[]>>();
  for (const r of reactionRows) {
    let emojiMap = reactionsByMessage.get(r.message_id);
    if (!emojiMap) {
      emojiMap = new Map();
      reactionsByMessage.set(r.message_id, emojiMap);
    }
    const list = emojiMap.get(r.emoji) ?? [];
    list.push(r.user_id);
    emojiMap.set(r.emoji, list);
  }

  return rows.map((row) => {
    const emojiMap = reactionsByMessage.get(String(row.id));
    const reactions: MessageReaction[] = [];
    if (emojiMap) {
      for (const [emoji, userIds] of emojiMap.entries()) {
        reactions.push({ emoji, userIds });
      }
    }
    return {
      id: String(row.id),
      channelId: String(row.channel_id),
      senderId: String(row.sender_id),
      senderName: String(row.sender_name),
      senderAvatar: String(row.sender_avatar),
      senderRole: row.sender_role as UserRole,
      content: String(row.content),
      createdAt: Number(row.created_at),
      reactions,
    };
  });
}

export function insertMessage(params: {
  id: string;
  channelId: string;
  senderId: string;
  content: string;
  createdAt: number;
}): ChatMessage {
  db.prepare(
    'INSERT INTO messages (id, channel_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(params.id, params.channelId, params.senderId, params.content, params.createdAt);

  const sender = getUserById(params.senderId);
  return {
    id: params.id,
    channelId: params.channelId,
    senderId: params.senderId,
    senderName: sender?.displayName ?? 'Üye',
    senderAvatar: sender?.avatarUrl ?? '',
    senderRole: sender?.role ?? 'member',
    content: params.content,
    createdAt: params.createdAt,
    reactions: [],
  };
}

export function getMessageReactions(messageId: string): MessageReaction[] {
  const rows = db
    .prepare('SELECT emoji, user_id FROM message_reactions WHERE message_id = ?')
    .all(messageId) as Array<{ emoji: string; user_id: string }>;
  const map = new Map<string, string[]>();
  for (const row of rows) {
    const arr = map.get(row.emoji) ?? [];
    arr.push(row.user_id);
    map.set(row.emoji, arr);
  }
  return Array.from(map.entries()).map(([emoji, userIds]) => ({ emoji, userIds }));
}

export function toggleReaction(messageId: string, emoji: string, userId: string): {
  channelId: string;
  reactions: MessageReaction[];
} | null {
  const msg = db
    .prepare('SELECT id, channel_id FROM messages WHERE id = ?')
    .get(messageId) as { id: string; channel_id: string } | undefined;
  if (!msg) return null;

  const existing = db
    .prepare('SELECT 1 FROM message_reactions WHERE message_id = ? AND emoji = ? AND user_id = ?')
    .get(messageId, emoji, userId);

  if (existing) {
    db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND emoji = ? AND user_id = ?').run(
      messageId,
      emoji,
      userId
    );
  } else {
    db.prepare('INSERT INTO message_reactions (message_id, emoji, user_id) VALUES (?, ?, ?)').run(
      messageId,
      emoji,
      userId
    );
  }

  return {
    channelId: msg.channel_id,
    reactions: getMessageReactions(messageId),
  };
}

export function listInvites(): InviteCode[] {
  const rows = db
    .prepare('SELECT code, created_by, created_at, expires_at, used_by, used_at FROM invites ORDER BY created_at DESC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    code: String(r.code),
    createdBy: String(r.created_by),
    createdAt: Number(r.created_at),
    expiresAt: Number(r.expires_at),
    usedBy: r.used_by ? String(r.used_by) : null,
    usedAt: r.used_at ? Number(r.used_at) : null,
  }));
}

export function createInvite(code: string, createdBy: string, ttlHours = 72): InviteCode {
  const createdAt = Date.now();
  const expiresAt = createdAt + ttlHours * 60 * 60 * 1000;
  db.prepare(
    'INSERT INTO invites (code, created_by, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(code, createdBy, createdAt, expiresAt);
  return {
    code,
    createdBy,
    createdAt,
    expiresAt,
    usedBy: null,
    usedAt: null,
  };
}

export function deleteInvite(code: string): boolean {
  const res = db.prepare('DELETE FROM invites WHERE code = ? AND used_by IS NULL').run(code);
  return Number(res.changes) > 0;
}

export function updateUserProfile(userId: string, displayName: string, avatarUrl: string): SquadUser | null {
  db.prepare('UPDATE users SET display_name = ?, avatar_url = ? WHERE id = ?').run(
    displayName,
    avatarUrl,
    userId
  );
  const updated = getUserById(userId);
  if (!updated) return null;
  const { passwordHash: _ignored, ...safeUser } = updated;
  return safeUser;
}

export function setUserStatus(userId: string, status: UserStatus): boolean {
  const res = db.prepare("UPDATE users SET status = ? WHERE id = ? AND role != 'admin'").run(status, userId);
  if (status === 'disabled') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
  return Number(res.changes) > 0;
}

export function removeMember(userId: string): boolean {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  const res = db.prepare("DELETE FROM users WHERE id = ? AND role != 'admin'").run(userId);
  return Number(res.changes) > 0;
}

export function saveSession(sessionId: string, userId: string, expiresAt: number): void {
  db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    sessionId,
    userId,
    Date.now(),
    expiresAt
  );
}

export function findValidSession(sessionId: string): { id: string; userId: string } | null {
  const row = db
    .prepare('SELECT id, user_id, expires_at FROM sessions WHERE id = ?')
    .get(sessionId) as { id: string; user_id: string; expires_at: number } | undefined;
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return null;
  }
  return { id: row.id, userId: row.user_id };
}

export function deleteSession(sessionId: string): void {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}
