import { Check, Copy, Download, Smartphone, WifiOff, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { appToast } from './AppToast';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, guide, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showGuide]);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const result = await install();
      if (result === 'accepted') {
        appToast.success('已开始安装到桌面');
        return;
      }
      if (result === 'dismissed') {
        return;
      }
    }
    setCopied(false);
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      appToast.success('已复制网址，去浏览器粘贴打开即可');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      appToast.info('请直接从浏览器地址栏复制当前网址');
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className="btn-secondary inline-flex h-9 sm:h-8.5 items-center justify-center gap-1.5 rounded-full px-2.5 sm:px-3 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
        title={isInstallable ? '一键安装为独立应用' : guide.title}
        aria-label={guide.buttonLabel}
      >
        <Download className="h-3.5 w-3.5 text-slate-500" />
        <span className="hidden sm:inline">{guide.buttonLabel}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F172A]/35 backdrop-blur-[2px] sm:p-4 animate-fade-in"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white shadow-[0_24px_54px_-12px_rgba(15,23,42,0.24),0_0_0_1px_rgba(15,23,42,0.06)] animate-sheet-up sm:animate-scale-in pb-safe sm:pb-0 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 移动端原生底部抽屉拖拽指示条 */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-0.5">
              <div className="h-1.5 w-10 rounded-full bg-slate-200" />
            </div>

            <div className="px-5 pt-3.5 pb-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF2F0] px-2.5 py-0.5 text-[11px] font-medium text-[#C8382E]">
                    <Smartphone className="h-3 w-3 shrink-0" />
                    <span>当前环境：{guide.envLabel}</span>
                  </div>
                  <h3 className="mt-2 text-base font-semibold tracking-[-0.015em] text-[#1F2329]">
                    {guide.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-[#F5F6F8] hover:text-[#1F2329] transition-colors cursor-pointer shrink-0"
                  aria-label="关闭指引"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <ol className="mt-4 space-y-2.5 text-xs leading-relaxed text-slate-600">
                {guide.steps.map((step, index) => (
                  <li key={index} className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F5F6F8] font-mono text-[11px] font-semibold text-[#D9463B] mt-0.5">
                      {index + 1}
                    </span>
                    <span className="flex-1">{step}</span>
                  </li>
                ))}
              </ol>

              <p className="mt-3.5 rounded-xl bg-[#FAFBFD] px-3 py-2.5 text-[11px] leading-relaxed text-slate-500">
                {guide.tip}
              </p>

              <div className="mt-4 flex items-center gap-2">
                {guide.canCopyUrl && (
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="btn-secondary flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-medium text-[#1F2329] cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>已复制网址</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-slate-500" />
                        <span>复制当前网址</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="btn-primary flex-1 rounded-xl py-2.5 text-xs font-medium cursor-pointer"
                >
                  知道了
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 left-3 right-3 sm:left-4 sm:right-auto md:bottom-4 z-50 flex items-center gap-2 rounded-xl bg-amber-50/95 backdrop-blur-md px-3.5 py-2.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.16)]">
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-600" />
      <span>当前处于离线状态，库存读写将在网络恢复后可用</span>
    </div>
  );
};
