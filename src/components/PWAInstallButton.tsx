import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="flex w-full items-center justify-center gap-2 rounded-md border border-[#38bdf8]/40 bg-[#0284c7]/15 px-3 py-2 text-xs font-medium text-[#7dd3fc] hover:bg-[#0284c7]/25 whitespace-nowrap"
      >
        <Download size={13} />
        <span>Install FLOODEX App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-[#38bdf8]/40 bg-[#0284c7]/15 px-3 py-2 text-xs font-medium text-[#7dd3fc] hover:bg-[#0284c7]/25 whitespace-nowrap"
        >
          <Share size={13} />
          <span>Install on iPhone / iPad</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-lg border border-[#293d5f] bg-[#0d1626] p-5 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <h3 id="ios-install-title" className="text-sm font-semibold text-[#f1f5f9]">
                  Install FLOODEX on iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded p-1 text-[#8ea0b8] hover:text-[#f1f5f9]"
                  aria-label="Close installation instructions"
                >
                  <X size={16} />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-[#cbd5e1] list-decimal list-inside">
                <li>Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Open FLOODEX from your home screen, then tap the bell icon to enable alerts.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-md border border-[#293d5f] bg-[#121e33] py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641]"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
