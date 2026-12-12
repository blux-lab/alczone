import React, { useEffect, useState } from 'react';
import { Download, MonitorDown, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-[#101626] px-3 py-2 text-xs font-medium text-amber-200 shadow-xl"
    >
      <WifiOff className="h-3.5 w-3.5 text-amber-400" />
      <span>Çevrimdışı — Bağlantı bekleniyor</span>
    </div>
  );
};

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'full' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          variant === 'compact'
            ? 'flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-sky-200 transition-colors hover:bg-sky-500/20'
            : 'flex w-full items-center justify-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-sky-200 transition-colors hover:bg-sky-500/20'
        }
      >
        {variant === 'compact' ? (
          <MonitorDown className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Download className="h-4 w-4 shrink-0" />
        )}
        <span>{isInstallable ? 'Uygulamayı Bilgisayara Kur' : 'Masaüstü Uygulaması Olarak Kur'}</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Masaüstü Uygulaması Kurulumu"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0b0f1a] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-white">
                ALCATRAZ ZONE Kurulumu
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Kapat"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                1. Safari alt araç çubuğunda <strong>Paylaş</strong> simgesine dokunun.
                <br />
                2. <strong>Ana Ekrana Ekle</strong> seçeneğine dokunun.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-300">
                <p>
                  Bu uygulamayı Windows bilgisayarınıza tarayıcı penceresi olmadan tek tıkla
                  masaüstü uygulaması olarak kurabilirsiniz:
                </p>
                <ol className="list-decimal space-y-1.5 pl-5 text-xs text-slate-300">
                  <li>
                    Chrome veya Edge adres çubuğunun sağ tarafındaki{' '}
                    <strong>Uygulamayı Yükle (bilgisayar + ok)</strong> simgesine tıklayın.
                  </li>
                  <li>
                    Simge görünmüyorsa sağ üst menüden (⋮) <strong>Yayınla, kaydet ve paylaş</strong>{' '}
                    → <strong>Sayfayı uygulama olarak yükle</strong> adımını seçin.
                  </li>
                  <li>
                    Masaüstünüze ve Başlat menüsüne <strong>ALCATRAZ ZONE</strong> ikonu eklenecektir.
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-[#9333EA] py-2 text-xs font-semibold text-white hover:bg-[#7e22ce]"
            >
              Anladım
            </button>
          </div>
        </div>
      )}
    </>
  );
};
