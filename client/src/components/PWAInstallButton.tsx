import { Download, WifiOff, X } from 'lucide-react';
import React, { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="btn-secondary inline-flex h-9 sm:h-auto items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs whitespace-nowrap shrink-0"
        title="安装为独立桌面 / 手机应用"
        aria-label="安装应用"
      >
        <Download className="h-3.5 w-3.5 text-slate-500" />
        <span className="hidden sm:inline">安装应用</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="btn-secondary inline-flex h-9 sm:h-auto items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs whitespace-nowrap shrink-0"
          title="添加到主屏幕"
          aria-label="添加到主屏幕"
        >
          <Download className="h-3.5 w-3.5 text-slate-500" />
          <span className="hidden sm:inline">添加到主屏</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/30 backdrop-blur-[2px] p-4 animate-fade-in"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-xl bg-white p-5 shadow-[0_24px_54px_-12px_rgba(15,23,42,0.24),0_0_0_1px_rgba(15,23,42,0.08)] animate-scale-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#111318]">安装到 iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600 list-decimal pl-4">
                <li>点击 Safari 底部工具栏中的「分享」按钮。</li>
                <li>向下滑动菜单，选择「添加到主屏幕」。</li>
                <li>点击右上角「添加」，即可像独立 App 一样启动。</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="btn-primary mt-4 w-full rounded-lg py-2 text-xs"
              >
                知道了
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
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
