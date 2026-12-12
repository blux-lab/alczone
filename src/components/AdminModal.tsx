import React, { useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Plus,
  Shield,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { InviteCode, SquadSettings, SquadUser } from '../types/app';
import { Avatar } from './Avatar';

interface AdminModalProps {
  squad: SquadSettings;
  users: SquadUser[];
  onRefreshWorkspace: () => Promise<void>;
  onClose: () => void;
}

export const AdminModal: React.FC<AdminModalProps> = ({
  squad,
  users,
  onRefreshWorkspace,
  onClose,
}) => {
  const [invites, setInvites] = useState<InviteCode[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(true);
  const [copiedCode, setCopiedCode] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const [squadName, setSquadName] = useState(squad.squadName);
  const [tagline, setTagline] = useState(squad.tagline);
  const [rules, setRules] = useState(squad.rules);
  const [savingSquad, setSavingSquad] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const loadInvites = async () => {
    setLoadingInvites(true);
    try {
      const res = await api.admin.listInvites();
      setInvites(res.invites);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Davetler yüklenemedi.');
    } finally {
      setLoadingInvites(false);
    }
  };

  useEffect(() => {
    loadInvites();
  }, []);

  const handleCreateInvite = async () => {
    setError('');
    setFeedback('');
    try {
      const res = await api.admin.createInvite();
      setInvites((prev) => [res.invite, ...prev]);
      setFeedback(`Yeni davet kodu üretildi: ${res.invite.code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Davet oluşturulamadı.');
    }
  };

  const handleDeleteInvite = async (code: string) => {
    setError('');
    try {
      await api.admin.deleteInvite(code);
      setInvites((prev) => prev.filter((i) => i.code !== code));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Davet silinemedi.');
    }
  };

  const handleCopy = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(code);
    window.setTimeout(() => setCopiedCode(''), 1800);
  };

  const handleToggleUserStatus = async (user: SquadUser) => {
    setError('');
    const nextStatus = user.status === 'active' ? 'disabled' : 'active';
    try {
      await api.admin.setUserStatus(user.id, nextStatus);
      await onRefreshWorkspace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Üye durumu değiştirilemedi.');
    }
  };

  const handleRemoveUser = async (userId: string) => {
    setError('');
    try {
      await api.admin.removeUser(userId);
      setConfirmRemoveId(null);
      await onRefreshWorkspace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Üye çıkarılamadı.');
    }
  };

  const handleSaveSquad = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSavingSquad(true);
    try {
      await api.admin.updateSquad({ squadName, tagline, rules });
      await onRefreshWorkspace();
      setFeedback('Takım ayarları güncellendi.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Takım ayarları kaydedilemedi.');
    } finally {
      setSavingSquad(false);
    }
  };

  const isSquadFull = users.length >= squad.maxMembers;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Yönetici Paneli"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="flex h-[min(88vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#0b0f1a] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#080b14] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-purple-400" />
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                ALCATRAZ ZONE Yönetici Paneli
              </h2>
              <p className="text-xs text-slate-400">
                Maksimum {squad.maxMembers} kişilik kontenjan, davetler ve üye guvenlik kontrolu
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
          {feedback && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
              {feedback}
            </div>
          )}

          {/* Member Roster */}
          <section className="rounded-xl border border-slate-800 bg-[#101626] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-sky-400" />
                <h3 className="font-display text-sm font-semibold text-white">
                  Kayıtlı Takım Üyeleri
                </h3>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-300 tabular-nums">
                {users.length} / {squad.maxMembers} Slot Dolu
              </span>
            </div>

            <div className="mt-4 divide-y divide-slate-800/80">
              {users.map((u) => (
                <div
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar
                      name={u.displayName}
                      avatarUrl={u.avatarUrl}
                      size="sm"
                      presence={u.status === 'active' ? u.presence : 'offline'}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-white">
                          {u.displayName}
                        </span>
                        <span className="font-mono text-xs text-slate-400">@{u.username}</span>
                      </div>
                      <div className="text-xs text-slate-400">
                        <span>{u.role === 'admin' ? 'Kurucu Yönetici' : 'Takım Üyesi'}</span>
                        <span aria-hidden="true"> · </span>
                        <span className={u.status === 'active' ? 'text-emerald-400' : 'text-rose-400'}>
                          {u.status === 'active' ? 'Aktif' : 'Devre Dışı'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {u.role !== 'admin' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleUserStatus(u)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          u.status === 'active'
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                            : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                        }`}
                      >
                        {u.status === 'active' ? (
                          <>
                            <Ban className="h-3.5 w-3.5" />
                            <span>Devre Dışı Bırak</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>Aktifleştir</span>
                          </>
                        )}
                      </button>

                      {confirmRemoveId === u.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleRemoveUser(u.id)}
                            className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                          >
                            Onayla
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(null)}
                            className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300"
                          >
                            Vazgeç
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(u.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Çıkar</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Invite Management */}
          <section className="rounded-xl border border-slate-800 bg-[#101626] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-purple-400" />
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    Tek Kullanımlık Davet Kodları
                  </h3>
                  <p className="text-xs text-slate-400">
                    Kodlar 72 saat geçerlidir ve yalnızca bir kez kullanılabilir.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isSquadFull}
                onClick={handleCreateInvite}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#9333EA] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7e22ce] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isSquadFull ? 'Kontenjan dolu (10/10)' : 'Yeni Davet Üret'}</span>
              </button>
            </div>

            <div className="mt-4 space-y-2">
              {loadingInvites ? (
                <div className="text-xs text-slate-400">Davetler yükleniyor...</div>
              ) : invites.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 py-4 text-center text-xs text-slate-500">
                  Henüz oluşturulmuş davet kodu yok.
                </div>
              ) : (
                invites.map((inv) => {
                  const used = Boolean(inv.usedBy);
                  const expired = inv.expiresAt < Date.now();
                  return (
                    <div
                      key={inv.code}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#070911] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-semibold text-white">
                          {inv.code}
                        </span>
                        <span className="text-xs text-slate-400">
                          {used ? 'Kullanıldı' : expired ? 'Süresi Doldu' : 'Aktif'}
                        </span>
                      </div>

                      {!used && !expired && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopy(inv.code)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-[#101626] px-2.5 py-1 text-xs text-slate-200 hover:border-purple-500/40"
                          >
                            {copiedCode === inv.code ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                                <span>Kopyalandı</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Kopyala</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteInvite(inv.code)}
                            className="rounded-md border border-rose-500/30 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/15"
                          >
                            İptal Et
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Squad Settings */}
          <section className="rounded-xl border border-slate-800 bg-[#101626] p-5">
            <h3 className="font-display text-sm font-semibold text-white">Takım Ayarları</h3>
            <form onSubmit={handleSaveSquad} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Takım Adı</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={40}
                    value={squadName}
                    onChange={(e) => setSquadName(e.target.value)}
                    className="w-full rounded-lg border border-slate-800 bg-[#070911] px-3 py-2 text-sm text-white focus:border-purple-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Slogan</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    className="w-full rounded-lg border border-slate-800 bg-[#070911] px-3 py-2 text-sm text-white focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Takım Kuralları
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={rules}
                  onChange={(e) => setRules(e.target.value)}
                  className="w-full rounded-lg border border-slate-800 bg-[#070911] px-3 py-2 text-sm text-white focus:border-purple-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingSquad}
                className="rounded-lg bg-[#9333EA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7e22ce] disabled:opacity-50"
              >
                {savingSquad ? 'Kaydediliyor...' : 'Takım Ayarlarını Kaydet'}
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
};
