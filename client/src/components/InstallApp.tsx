import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function InstallApp() {
  const { isInstallable, isInstalled, guide, install } = usePWAInstall();
  const [openGuide, setOpenGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) return null;

  async function handleInstall() {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted' || outcome === 'dismissed') {
        setOpenGuide(false);
        return;
      }
    }
    setOpenGuide((value) => !value);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  }

  return (
    <div className="text-center">
      <button
        type="button"
        className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-[13px] font-medium text-[#4D596B] transition-colors hover:bg-[#EDEFF3] hover:text-[#1F2329] focus-visible:outline-2 focus-visible:outline-[#D9463B]"
        onClick={() => void handleInstall()}
        aria-expanded={openGuide}
      >
        <Download className="size-4" />
        {guide.buttonLabel}
      </button>
      {openGuide && (
        <div
          role="status"
          className="mx-auto mt-1 max-w-[388px] rounded-xl border border-[#E6E8EE] bg-white p-4 text-left text-[13px] leading-relaxed text-slate-600 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#1F2329]">{guide.title}</span>
            <span className="rounded-full bg-[#FFF2F0] px-2 py-0.5 text-[11px] font-medium text-[#C8382E] shrink-0">
              {guide.envLabel}
            </span>
          </div>
          <ol className="space-y-1.5 text-xs list-decimal pl-4 text-slate-600">
            {guide.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          <p className="text-xs text-slate-500">{guide.tip}</p>
          {guide.canCopyUrl && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#1F2329] cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  已复制网址
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-500" />
                  复制当前网址
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
