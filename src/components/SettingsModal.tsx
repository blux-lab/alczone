import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Keyboard,
  LogOut,
  Mic,
  Palette,
  Sliders,
  Upload,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { VoiceEngine } from '../lib/voiceEngine';
import type { AudioPreferences, SquadUser } from '../types/app';
import { ALCATRAZ_EMBLEM_URL, Avatar } from './Avatar';

interface SettingsModalProps {
  currentUser: SquadUser;
  audioPrefs: AudioPreferences;
  voiceEngine: VoiceEngine | null;
  onUpdateAudioPrefs: (next: AudioPreferences) => void;
  onUserUpdated: (user: SquadUser) => void;
  onLogout: () => Promise<void>;
  onClose: () => void;
}

type SettingsTab = 'account' | 'voice' | 'notifications' | 'appearance';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  currentUser,
  audioPrefs,
  voiceEngine,
  onUpdateAudioPrefs,
  onUserUpdated,
  onLogout,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('account');

  // Account state
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [avatarUrl, setAvatarUrl] = useState(currentUser.avatarUrl);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');

  // Devices & Mic Test
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [testingMic, setTestingMic] = useState(false);
  const [loopback, setLoopback] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micTriggered, setMicTriggered] = useState(false);
  const [micError, setMicError] = useState('');
  const [capturingKey, setCapturingKey] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    const loadDevices = async () => {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        if (!active) return;
        setInputDevices(list.filter((d) => d.kind === 'audioinput'));
        setOutputDevices(list.filter((d) => d.kind === 'audiooutput'));
      } catch {
        // Ignore device enumeration restrictions
      }
    };
    loadDevices();
    return () => {
      active = false;
      voiceEngine?.stopMicTest();
    };
  }, [voiceEngine]);

  useEffect(() => {
    if (!capturingKey) return;
    const handleKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        onUpdateAudioPrefs({ ...audioPrefs, pushToTalkKey: e.code });
      }
      setCapturingKey(false);
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [capturingKey, audioPrefs, onUpdateAudioPrefs]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileErr('');
    setProfileMsg('');
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({ displayName, avatarUrl });
      onUserUpdated(res.user);
      setProfileMsg('Profil basariyla guncellendi.');
    } catch (err) {
      setProfileErr(err instanceof ApiError ? err.message : 'Profil guncellenemedi.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 160;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, 160, 160);
        const dataUrl = canvas.toDataURL('image/webp', 0.85);
        setAvatarUrl(dataUrl);
      };
      if (typeof reader.result === 'string') img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const toggleMicTest = async () => {
    if (!voiceEngine) return;
    setMicError('');
    if (testingMic) {
      voiceEngine.stopMicTest();
      setTestingMic(false);
      setMicLevel(0);
      setMicTriggered(false);
      return;
    }
    try {
      await voiceEngine.startMicTest(audioPrefs, loopback, (level, triggered) => {
        setMicLevel(level);
        setMicTriggered(triggered);
      });
      setTestingMic(true);
    } catch {
      setMicError('Mikrofon erisimi saglanamadi. Tarayici veya sistem iznini kontrol edin.');
    }
  };

  const handleLoopbackToggle = () => {
    const next = !loopback;
    setLoopback(next);
    voiceEngine?.setMicTestLoopback(next);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ayarlar"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="flex h-[min(86vh,680px)] w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-800 bg-[#0b0f1a] shadow-2xl">
        {/* Left Settings Nav */}
        <aside className="flex w-56 shrink-0 flex-col justify-between border-r border-slate-800 bg-[#080b14] p-4">
          <div className="space-y-1">
            <div className="mb-3 px-2.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Kullanici Ayarlari
            </div>

            <button
              type="button"
              onClick={() => setTab('account')}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === 'account'
                  ? 'bg-purple-600/20 text-white'
                  : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
              }`}
            >
              <User className="h-4 w-4" />
              <span>Hesap & Profil</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('voice')}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === 'voice'
                  ? 'bg-purple-600/20 text-white'
                  : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
              }`}
            >
              <Mic className="h-4 w-4" />
              <span>Ses & Mikrofon</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('notifications')}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === 'notifications'
                  ? 'bg-purple-600/20 text-white'
                  : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
              }`}
            >
              <Bell className="h-4 w-4" />
              <span>Bildirimler</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('appearance')}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === 'appearance'
                  ? 'bg-purple-600/20 text-white'
                  : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
              }`}
            >
              <Palette className="h-4 w-4" />
              <span>Gorunum & Performans</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/20"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Oturumu Kapat</span>
          </button>
        </aside>

        {/* Main Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
            <h2 className="font-display text-lg font-semibold text-white">
              {tab === 'account' && 'Hesap ve Profil Ayarlari'}
              {tab === 'voice' && 'Mikrofon, Ses ve Gelismis DSP'}
              {tab === 'notifications' && 'Bildirim Tercihleri'}
              {tab === 'appearance' && 'Gorunum ve Performans Optimizasyonu'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6">
            {tab === 'account' && (
              <form onSubmit={handleSaveProfile} className="max-w-lg space-y-5">
                <div className="flex items-center gap-4">
                  <Avatar name={displayName || currentUser.displayName} avatarUrl={avatarUrl} size="lg" />
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#101626] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-purple-500/50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Fotograf Yukle</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAvatarUrl(ALCATRAZ_EMBLEM_URL)}
                        className="rounded-lg border border-slate-800 bg-[#070911] px-3 py-1.5 text-xs text-slate-300 hover:text-white"
                      >
                        AZ Amblemi
                      </button>
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={() => setAvatarUrl('')}
                          className="rounded-lg border border-slate-800 px-2.5 py-1.5 text-xs text-slate-400 hover:text-white"
                        >
                          Kaldir
                        </button>
                      )}
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleAvatarUpload}
                      className="hidden"
                    />
                    <p className="text-[11px] text-slate-500">
                      Kullanici Adi: @{currentUser.username} · Rol:{' '}
                      {currentUser.role === 'admin' ? 'Kurucu Yonetici' : 'Takim Uyesi'}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Gorunen Ad
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full rounded-lg border border-slate-800 bg-[#070911] px-3 py-2 text-sm text-white focus:border-purple-500 focus:outline-none"
                  />
                </div>

                {profileErr && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    {profileErr}
                  </div>
                )}
                {profileMsg && (
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                    {profileMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingProfile}
                  className="rounded-lg bg-[#9333EA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7e22ce] disabled:opacity-50"
                >
                  {savingProfile ? 'Kaydediliyor...' : 'Degisiklikleri Kaydet'}
                </button>
              </form>
            )}

            {tab === 'voice' && (
              <div className="space-y-6">
                {/* Input / Output Device Selectors */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
                      <Mic className="h-3.5 w-3.5 text-purple-400" />
                      <span>Giris Cihazi (Mikrofon)</span>
                    </label>
                    <select
                      value={audioPrefs.inputDeviceId}
                      onChange={(e) =>
                        onUpdateAudioPrefs({ ...audioPrefs, inputDeviceId: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-800 bg-[#070911] px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                    >
                      <option value="default">Varsayilan Sistem Mikrofonu</option>
                      {inputDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Mikrofon (${d.deviceId.slice(0, 6)})`}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
                      <Volume2 className="h-3.5 w-3.5 text-sky-400" />
                      <span>Cikis Cihazi (Kulaklik / Hoparlor)</span>
                    </label>
                    <select
                      value={audioPrefs.outputDeviceId}
                      onChange={(e) =>
                        onUpdateAudioPrefs({ ...audioPrefs, outputDeviceId: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-800 bg-[#070911] px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                    >
                      <option value="default">Varsayilan Sistem Cikisi</option>
                      {outputDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Ses Cikisi (${d.deviceId.slice(0, 6)})`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Microphone Test & Calibration */}
                <div className="rounded-xl border border-slate-800 bg-[#101626] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-white">Mikrofon Test Ekrani</div>
                      <p className="text-xs text-slate-400">
                        Giris seviyesini olcun ve ses esigini test edin.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleLoopbackToggle}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          loopback
                            ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                            : 'border-slate-800 bg-[#070911] text-slate-400 hover:text-white'
                        }`}
                      >
                        {loopback ? 'Kendini Dinle: Acik' : 'Kendini Dinle: Kapali'}
                      </button>
                      <button
                        type="button"
                        onClick={toggleMicTest}
                        className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition-colors ${
                          testingMic ? 'bg-rose-600 hover:bg-rose-500' : 'bg-[#9333EA] hover:bg-[#7e22ce]'
                        }`}
                      >
                        {testingMic ? 'Testi Durdur' : 'Mikrofonu Test Et'}
                      </button>
                    </div>
                  </div>

                  {micError && (
                    <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                      {micError}
                    </div>
                  )}

                  <div className="mt-4">
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-slate-400">
                        Durum: {testingMic ? (micTriggered ? 'Ses Algilaniyor' : 'Sessiz') : 'Hazir'}
                      </span>
                      <span className="font-mono text-slate-300 tabular-nums">{micLevel}%</span>
                    </div>
                    <div className="relative h-3 w-full overflow-hidden rounded-full bg-[#070911]">
                      <div
                        style={{ transform: `scaleX(${micLevel / 100})` }}
                        className={`h-full w-full origin-left transition-transform duration-75 ${
                          micTriggered
                            ? 'bg-gradient-to-r from-[#9333EA] to-[#0EA5E9]'
                            : 'bg-slate-600'
                        }`}
                      />
                      {!audioPrefs.autoSensitivity && (
                        <div
                          style={{ left: `${audioPrefs.sensitivityThreshold}%` }}
                          className="absolute top-0 bottom-0 w-0.5 bg-amber-400"
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Sensitivity & Push to Talk */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-800 bg-[#101626] p-4">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                        <Sliders className="h-3.5 w-3.5 text-purple-400" />
                        <span>Mikrofon Hassasiyeti</span>
                      </span>
                      <label className="flex items-center gap-1.5 text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={audioPrefs.autoSensitivity}
                          onChange={(e) =>
                            onUpdateAudioPrefs({
                              ...audioPrefs,
                              autoSensitivity: e.target.checked,
                            })
                          }
                          className="accent-purple-500"
                        />
                        <span>Otomatik</span>
                      </label>
                    </div>
                    <div className="mt-3">
                      <input
                        type="range"
                        min={2}
                        max={60}
                        disabled={audioPrefs.autoSensitivity}
                        value={audioPrefs.sensitivityThreshold}
                        onChange={(e) =>
                          onUpdateAudioPrefs({
                            ...audioPrefs,
                            sensitivityThreshold: Number(e.target.value),
                          })
                        }
                        className="w-full cursor-pointer accent-purple-500 disabled:opacity-40"
                      />
                      <div className="mt-1 flex justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                        <span>Dusuk Esik</span>
                        <span>{audioPrefs.autoSensitivity ? 'Oto' : `${audioPrefs.sensitivityThreshold}%`}</span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#101626] p-4">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                        <Keyboard className="h-3.5 w-3.5 text-sky-400" />
                        <span>Push to Talk (Bas-Konus)</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={audioPrefs.pushToTalk}
                        onChange={(e) =>
                          onUpdateAudioPrefs({ ...audioPrefs, pushToTalk: e.target.checked })
                        }
                        className="accent-purple-500"
                      />
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-400">Aktif Tus:</span>
                      <button
                        type="button"
                        onClick={() => setCapturingKey(true)}
                        className={`rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors ${
                          capturingKey
                            ? 'border-purple-500 bg-purple-500/20 text-purple-200'
                            : 'border-slate-800 bg-[#070911] text-white hover:border-slate-700'
                        }`}
                      >
                        {capturingKey ? 'Bir tusa basin...' : audioPrefs.pushToTalkKey}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Noise Suppression & WebRTC Hardware Flags */}
                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-[#101626] p-4">
                  <div className="text-xs font-semibold text-white">
                    Gurultu Azaltma ve Ses Filtreleri (0 TL Dahili DSP)
                  </div>

                  <label className="flex items-center justify-between py-1 text-xs text-slate-300">
                    <span>Arka Plan Gurultu Engelleme (Klavye / Fan Filtresi)</span>
                    <input
                      type="checkbox"
                      checked={audioPrefs.noiseSuppression}
                      onChange={(e) =>
                        onUpdateAudioPrefs({ ...audioPrefs, noiseSuppression: e.target.checked })
                      }
                      className="accent-purple-500"
                    />
                  </label>

                  <label className="flex items-center justify-between py-1 text-xs text-slate-300">
                    <span>Akilli Gurultu Kapisi (Konusma Disinda Mikrofonu Kes)</span>
                    <input
                      type="checkbox"
                      checked={audioPrefs.noiseGateEnabled}
                      onChange={(e) =>
                        onUpdateAudioPrefs({ ...audioPrefs, noiseGateEnabled: e.target.checked })
                      }
                      className="accent-purple-500"
                    />
                  </label>

                  <label className="flex items-center justify-between py-1 text-xs text-slate-300">
                    <span>Yanki Engelleme (Echo Cancellation)</span>
                    <input
                      type="checkbox"
                      checked={audioPrefs.echoCancellation}
                      onChange={(e) =>
                        onUpdateAudioPrefs({ ...audioPrefs, echoCancellation: e.target.checked })
                      }
                      className="accent-purple-500"
                    />
                  </label>

                  <label className="flex items-center justify-between py-1 text-xs text-slate-300">
                    <span>Otomatik Kazanc Kontrolu (AGC)</span>
                    <input
                      type="checkbox"
                      checked={audioPrefs.autoGainControl}
                      onChange={(e) =>
                        onUpdateAudioPrefs({ ...audioPrefs, autoGainControl: e.target.checked })
                      }
                      className="accent-purple-500"
                    />
                  </label>

                  <p className="border-t border-slate-800 pt-2 text-[11px] text-slate-500">
                    Not: Ticari Krisp yapay zeka SDK&apos;si ucretli oldugu icin uygulama ucretsiz
                    WebRTC donanim filtreleri ve Web Audio yuksek geciren + gurultu kapisi DSP
                    altyapisini kullanir.
                  </p>
                </div>
              </div>
            )}

            {tab === 'notifications' && (
              <div className="max-w-lg space-y-4">
                <div className="rounded-xl border border-slate-800 bg-[#101626] p-4">
                  <label className="flex items-center justify-between text-sm text-slate-200">
                    <div>
                      <div className="font-medium">Bildirim Sesleri</div>
                      <div className="text-xs text-slate-400">
                        Yeni mesaj ve ses odasi giris/cikis sesli uyarilari.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={audioPrefs.notifySounds}
                      onChange={(e) =>
                        onUpdateAudioPrefs({ ...audioPrefs, notifySounds: e.target.checked })
                      }
                      className="accent-purple-500"
                    />
                  </label>
                </div>
              </div>
            )}

            {tab === 'appearance' && (
              <div className="max-w-lg space-y-4">
                <div className="space-y-3 rounded-xl border border-slate-800 bg-[#101626] p-4">
                  <label className="flex items-center justify-between text-sm text-slate-200">
                    <div>
                      <div className="font-medium">Arayuz ve Ses Halka Animasyonlari</div>
                      <div className="text-xs text-slate-400">
                        Kapatildiginda dusuk CPU/RAM modu aktif olur (prefers-reduced-motion uyumlu).
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={audioPrefs.animationsEnabled}
                      onChange={(e) =>
                        onUpdateAudioPrefs({
                          ...audioPrefs,
                          animationsEnabled: e.target.checked,
                        })
                      }
                      className="accent-purple-500"
                    />
                  </label>

                  <label className="flex items-center justify-between border-t border-slate-800 pt-3 text-sm text-slate-200">
                    <div>
                      <div className="font-medium">Kompakt Mesaj Gorunumu</div>
                      <div className="text-xs text-slate-400">
                        Ayni ekranda daha fazla sohbet satiri gosterir.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={audioPrefs.compactMode}
                      onChange={(e) =>
                        onUpdateAudioPrefs({ ...audioPrefs, compactMode: e.target.checked })
                      }
                      className="accent-purple-500"
                    />
                  </label>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#101626] p-4">
                  <div className="text-xs font-semibold text-white">Vurgu Rengi</div>
                  <div className="mt-3 flex gap-2">
                    {(['purple', 'blue', 'pink'] as const).map((hue) => (
                      <button
                        key={hue}
                        type="button"
                        onClick={() => onUpdateAudioPrefs({ ...audioPrefs, accentHue: hue })}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                          audioPrefs.accentHue === hue
                            ? 'border-purple-500 bg-purple-500/20 text-white'
                            : 'border-slate-800 bg-[#070911] text-slate-400 hover:text-white'
                        }`}
                      >
                        {hue === 'purple' ? 'Neon Mor' : hue === 'blue' ? 'Elektrik Mavi' : 'Siber Pembe'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
