import React, { useState } from 'react';
import { KeyRound, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AuthBootstrapState, SquadUser } from '../types/app';
import { ALCATRAZ_EMBLEM_URL } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthPortalProps {
  bootstrap: AuthBootstrapState;
  onAuthenticated: (user: SquadUser) => void;
}

const PRESET_AVATARS = [
  '',
  '/assets/aistudio/Neon_Alcatraz_Zone_Gaming_Amblemi_38b97112.png',
];

export const AuthPortal: React.FC<AuthPortalProps> = ({ bootstrap, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'invite'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isSquadFull = bootstrap.memberCount >= bootstrap.maxMembers;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (!bootstrap.hasAdmin) {
        const res = await api.setupAdmin({
          username,
          displayName: displayName || username,
          password,
          avatarUrl,
        });
        onAuthenticated(res.user);
        return;
      }

      if (mode === 'invite') {
        const res = await api.registerInvite({
          inviteCode,
          username,
          displayName: displayName || username,
          password,
          avatarUrl,
        });
        onAuthenticated(res.user);
        return;
      }

      const res = await api.login({ username, password });
      onAuthenticated(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Baglanti sirasinda bir hata olustu.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-y-auto bg-[#070911] px-4 py-8">
      {/* Subtle controlled ambient radial backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(147,51,234,0.16),transparent_45%),radial-gradient(circle_at_75%_75%,rgba(14,165,233,0.12),transparent_45%)]"
      />

      <div className="relative z-10 grid w-full max-w-4xl grid-cols-1 overflow-hidden rounded-2xl border border-slate-800/80 bg-[#0b0f1a] shadow-2xl lg:grid-cols-12">
        {/* Left Brand Showcase */}
        <div className="flex flex-col justify-between border-b border-slate-800/80 bg-[#080b14] p-8 lg:col-span-5 lg:border-r lg:border-b-0">
          <div>
            <div className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#070911]">
              <img
                src={ALCATRAZ_EMBLEM_URL}
                alt="ALCATRAZ ZONE"
                referrerPolicy="no-referrer"
                className="aspect-[16/10] w-full object-cover"
              />
            </div>

            <h1 className="mt-6 font-display text-2xl font-bold tracking-wide text-white text-balance">
              {bootstrap.squadName}
            </h1>
            <p className="mt-1.5 text-xs font-medium tracking-[0.14em] text-sky-400">
              {bootstrap.tagline}
            </p>
            <p className="mt-4 text-sm leading-relaxed text-slate-400">
              Yalnizca davetli ozel takim uyeleri icin sifreli oturum, anlik mesajlasma ve dusuk
              gecikmeli WebRTC sesli iletisim merkezi.
            </p>
          </div>

          <div className="mt-6 space-y-3 border-t border-slate-800/80 pt-4 text-xs text-slate-400">
            <div className="flex items-center justify-between">
              <span>Takim Kontenjani</span>
              <span className="font-mono font-semibold text-slate-200 tabular-nums">
                {bootstrap.memberCount} / {bootstrap.maxMembers} Uye
              </span>
            </div>
            <PWAInstallButton variant="full" />
          </div>
        </div>

        {/* Right Auth Form */}
        <div className="flex flex-col justify-center p-8 lg:col-span-7">
          {!bootstrap.hasAdmin ? (
            <div className="mb-6">
              <div className="flex items-center gap-2 text-xs font-medium text-purple-400">
                <ShieldCheck className="h-4 w-4" />
                <span>Ilk Kurulum</span>
              </div>
              <h2 className="mt-1.5 font-display text-xl font-semibold text-white">
                Kurucu Yonetici Hesabi Olustur
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Bu hesap takimin tek kurucu yoneticisi olacak ve diger 4 uye icin davet kodu
                uretebilecektir.
              </p>
            </div>
          ) : (
            <div className="mb-6">
              <div className="inline-flex rounded-lg border border-slate-800 bg-[#070911] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className={`flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    mode === 'login'
                      ? 'bg-[#9333EA] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Giris Yap</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('invite');
                    setError('');
                  }}
                  className={`flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    mode === 'invite'
                      ? 'bg-[#9333EA] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Davet Kodu ile Katil</span>
                </button>
              </div>
              <h2 className="mt-4 font-display text-xl font-semibold text-white">
                {mode === 'login' ? 'Takim Oturumu Ac' : 'Davet ile Takima Katil'}
              </h2>
            </div>
          )}

          {bootstrap.hasAdmin && mode === 'invite' && isSquadFull && (
            <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              Takim su anda maksimum 5 uye kapasitesine ulasmistir. Yeni uye kaydi yonetici bir slot
              acana kadar kapalidir.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {bootstrap.hasAdmin && mode === 'invite' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Davet Kodu
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="AZ-XXXX-XXXX"
                    className="w-full rounded-lg border border-slate-800 bg-[#070911] py-2.5 pr-3 pl-9 font-mono text-sm text-white uppercase placeholder:text-slate-600 focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Kullanici Adi
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ornek_oyuncu"
                  className="w-full rounded-lg border border-slate-800 bg-[#070911] px-3 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-purple-500 focus:outline-none"
                />
              </div>

              {(!bootstrap.hasAdmin || mode === 'invite') && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Gorunen Ad
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Takim Içi Adin"
                    className="w-full rounded-lg border border-slate-800 bg-[#070911] px-3 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-purple-500 focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Sifre</label>
              <input
                type="password"
                required
                minLength={6}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="En az 6 karakter"
                className="w-full rounded-lg border border-slate-800 bg-[#070911] px-3 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-purple-500 focus:outline-none"
              />
            </div>

            {(!bootstrap.hasAdmin || mode === 'invite') && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Profil Gorseli (Opsiyonel)
                </label>
                <div className="flex items-center gap-2">
                  {PRESET_AVATARS.map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setAvatarUrl(preset)}
                      className={`h-9 rounded-lg border px-3 text-xs whitespace-nowrap transition-colors ${
                        avatarUrl === preset
                          ? 'border-purple-500 bg-purple-500/15 text-purple-200'
                          : 'border-slate-800 bg-[#070911] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {preset ? 'AZ Amblemi' : 'Bas Harf'}
                    </button>
                  ))}
                  <input
                    type="url"
                    value={avatarUrl.startsWith('https://') ? avatarUrl : ''}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder="veya https:// gorsel baglantisi"
                    className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-[#070911] px-3 py-2 text-xs text-white placeholder:text-slate-600 focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || (bootstrap.hasAdmin && mode === 'invite' && isSquadFull)}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#9333EA] to-[#0EA5E9] px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading
                ? 'Isleniyor...'
                : !bootstrap.hasAdmin
                  ? 'Kurucu Hesabi Olustur ve Baslat'
                  : mode === 'invite'
                    ? 'Daveti Onayla ve Katil'
                    : 'ALCATRAZ ZONE Giris Yap'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
