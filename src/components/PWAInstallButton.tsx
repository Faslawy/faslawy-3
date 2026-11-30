import {useState} from 'react';
import {Download} from 'lucide-react';
import {usePWAInstall} from '../lib/pwa';

export function PWAInstallButton({variant = 'light'}: {variant?: 'light' | 'dark'}) {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex min-h-[40px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
          variant === 'dark'
            ? 'border border-[#D4A63A]/50 bg-[#D4A63A]/15 text-[#D4A63A] hover:bg-[#D4A63A]/25'
            : 'border border-[#075B45]/25 bg-[#EAF4EF] text-[#073D32] hover:bg-[#075B45] hover:text-white'
        }`}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[#075B45]/25 bg-white px-3 py-1.5 text-xs font-bold text-[#073D32]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>تثبيت على iPhone</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-right shadow-xl">
              <h3 className="text-lg font-bold text-[#073D32]">تثبيت فصلاوي على iOS</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#64736D]">
                1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط Safari.
                <br />
                2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 min-h-[44px] w-full cursor-pointer rounded-xl bg-[#075B45] py-2 text-sm font-bold text-white"
              >
                إغلاق
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
