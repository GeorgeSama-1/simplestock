import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// The browser can offer installation before the login screen is mounted.
let pending: InstallPrompt | null = null;
let installed = false;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  pending = event as InstallPrompt;
  installed = false;
});
window.addEventListener('appinstalled', () => {
  installed = true;
  pending = null;
});

function instructions() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    return '用 Safari 打开此页，轻点「共享」→「添加到主屏幕」。如果看到「作为网页 App 打开」，请打开该选项，再轻点「添加」。';
  }
  if (/Android/.test(ua)) return '用 Chrome 打开此页，在右上角菜单中选择「添加到主屏幕」→「安装」。';
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium/.test(ua)) {
    return '在 macOS 14 或更高版本的 Safari 中，选择「文件」→「添加到程序坞」。';
  }
  if (/Edg\//.test(ua)) return '打开 Edge 右上角菜单，在「应用」中选择安装此网站。';
  return '用 Chrome 打开此页，在右上角菜单中选择「投放、保存和分享」→「将网页安装为应用」。也可以点击地址栏中的安装图标。';
}

export function InstallApp() {
  const standalone = window.matchMedia('(display-mode: standalone)');
  const [hidden, setHidden] = useState(() => installed || standalone.matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);
  const [guide, setGuide] = useState(false);
  useEffect(() => {
    const hide = () => setHidden(true);
    const show = () => setHidden(standalone.matches);
    window.addEventListener('appinstalled', hide);
    window.addEventListener('beforeinstallprompt', show);
    return () => {
      window.removeEventListener('appinstalled', hide);
      window.removeEventListener('beforeinstallprompt', show);
    };
  }, []);
  if (hidden) return null;

  async function install() {
    if (!pending) return setGuide((value) => !value);
    const event = pending;
    pending = null;
    setGuide(false);
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === 'accepted') setHidden(true);
    } catch {
      setGuide(true);
    }
  }

  return (
    <div className="text-center">
      <button type="button" className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-[13px] font-medium text-[#4D596B] transition-colors hover:bg-[#EDEFF3] hover:text-[#1F2329] focus-visible:outline-2 focus-visible:outline-[#D9463B]"
        onClick={install} aria-expanded={guide}>
        <Download className="size-4" />安装应用
      </button>
      {guide && (
        <div role="status" className="mx-auto mt-1 max-w-[388px] rounded-xl border border-[#E6E8EE] bg-white p-4 text-left text-[13px] leading-relaxed text-slate-600">
          <p>{instructions()}</p>
          <p className="mt-2 text-xs text-slate-500">安装后可独立打开。查看和更新库存需要联网。</p>
        </div>
      )}
    </div>
  );
}
