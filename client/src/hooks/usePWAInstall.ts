import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

export type InstallPlatform =
  | 'wechat-qq'
  | 'ios-safari'
  | 'ios-other'
  | 'harmony'
  | 'android-domestic'
  | 'android-chrome'
  | 'macos-safari'
  | 'desktop-edge'
  | 'desktop-other';

export interface InstallGuideInfo {
  platform: InstallPlatform;
  envLabel: string;
  title: string;
  buttonLabel: string;
  steps: string[];
  tip: string;
  canCopyUrl?: boolean;
}

// 模块级捕获 beforeinstallprompt，避免在登录页触发后、进入工作台挂载按钮时丢失事件
let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalInstalled = false;
const promptListeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of promptListeners) {
    fn();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    globalDeferredPrompt = event as BeforeInstallPromptEvent;
    globalInstalled = false;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    globalInstalled = true;
    globalDeferredPrompt = null;
    notifyListeners();
  });
}

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    globalInstalled ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function detectInstallGuide(): InstallGuideInfo {
  if (typeof navigator === 'undefined') {
    return {
      platform: 'desktop-other',
      envLabel: '浏览器',
      title: '安装到桌面',
      buttonLabel: '安装应用',
      steps: ['在浏览器地址栏右侧点击安装图标，或打开浏览器菜单选择「安装应用」。'],
      tip: '安装后可像独立 App 一样从桌面直接打开。',
    };
  }

  const ua = navigator.userAgent;
  const isIPadDesktopUA = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || isIPadDesktopUA;

  // 1. 微信 / 企业微信 / QQ 内置浏览器
  if (/MicroMessenger|wxwork|QQ\//i.test(ua)) {
    return {
      platform: 'wechat-qq',
      envLabel: /MicroMessenger|wxwork/i.test(ua) ? '微信内置浏览器' : 'QQ 内置浏览器',
      title: '请先在系统浏览器中打开',
      buttonLabel: '安装应用',
      steps: [
        '点击屏幕右上角「···」菜单按钮。',
        isIOS
          ? '选择「在 Safari 中打开」（或「在默认浏览器打开」）。'
          : '选择「在默认浏览器打开」（推荐使用系统浏览器或 Chrome）。',
        '打开后再次点击「安装应用」，即可添加到手机桌面全屏使用。',
      ],
      tip: '微信 / QQ 内置页面限制了直接安装，跳转系统浏览器后几秒即可装好。',
      canCopyUrl: true,
    };
  }

  // 2. iPhone / iPad
  if (isIOS) {
    const isNonSafariIOS = /CriOS|FxiOS|EdgiOS|Quark|UCBrowser|baiduboxapp|MQQBrowser/i.test(ua);
    if (isNonSafariIOS) {
      return {
        platform: 'ios-other',
        envLabel: 'iPhone / iPad 浏览器',
        title: '安装到苹果手机桌面',
        buttonLabel: '添加到主屏',
        steps: [
          '先点击当前浏览器的「分享」按钮，查看是否有「添加到主屏幕」选项。',
          '如果没有，可点下方复制网址，用苹果自带的「Safari 浏览器」打开。',
          '在 Safari 底部点「分享」→「添加到主屏幕」→「添加」即可。',
        ],
        tip: '使用 Safari 添加到主屏幕可获得最完整的全屏 App 体验。',
        canCopyUrl: true,
      };
    }

    return {
      platform: 'ios-safari',
      envLabel: 'iPhone / iPad · Safari',
      title: '安装到 iPhone / iPad',
      buttonLabel: '添加到主屏',
      steps: [
        '点击 Safari 底部工具栏中间的「分享」图标（向上箭头方框）。',
        '向上滑动弹出的菜单，选择「添加到主屏幕」。',
        '如看到「作为网页 App 打开」开关请保持开启，再点击右上角「添加」。',
      ],
      tip: '添加后桌面会出现「极简进销存」图标，点开即全屏运行，无浏览器地址栏。',
    };
  }

  // 3. 鸿蒙 / 华为浏览器
  if (/HarmonyOS|OpenHarmony|HuaweiBrowser|HBPC/i.test(ua)) {
    return {
      platform: 'harmony',
      envLabel: '华为 / 鸿蒙浏览器',
      title: '安装到华为 / 鸿蒙桌面',
      buttonLabel: '安装应用',
      steps: [
        '点击浏览器底部或右上角的「菜单」按钮（≡ 或 ⋮）。',
        '在菜单中找到并选择「添加至桌面」或「安装应用」（部分版本在工具箱中）。',
        '确认添加后，即可从手机桌面像独立 App 一样直接打开。',
      ],
      tip: '若系统弹窗提示授予「创建桌面快捷方式」权限，请点击允许。',
    };
  }

  // 4. 常见国产安卓浏览器（小米 / OPPO / vivo / 夸克 / UC / QQ浏览器 / 百度 / 三星）
  if (/Android/i.test(ua)) {
    const isDomesticAndroid =
      /MiuiBrowser|XiaoMi|HeyTapBrowser|OPPO|VivoBrowser|Quark|UCBrowser|MQQBrowser|baiduboxapp|SamsungBrowser|SogouMobileBrowser/i.test(
        ua
      );
    if (isDomesticAndroid) {
      return {
        platform: 'android-domestic',
        envLabel: '安卓手机浏览器',
        title: '安装到手机桌面',
        buttonLabel: '安装应用',
        steps: [
          '点击浏览器底部或右上角的「菜单」图标（≡ 或 ⋮）。',
          '选择「添加到桌面」、「添加到主屏幕」或「安装应用」。',
          '如果当前浏览器未显示该选项，可复制网址用 Chrome 或 Edge 打开后一键安装。',
        ],
        tip: '如弹出「创建桌面快捷方式」权限提示，请允许后再确认添加。',
        canCopyUrl: true,
      };
    }

    return {
      platform: 'android-chrome',
      envLabel: /EdgA\//i.test(ua) ? '安卓 · Edge' : '安卓 · Chrome',
      title: '安装到安卓手机桌面',
      buttonLabel: '安装应用',
      steps: [
        '点击浏览器右上角的「⋮」菜单按钮。',
        '选择「安装应用」或「添加到主屏幕」→「安装」。',
        '确认后桌面会生成独立图标，打开即全屏运行。',
      ],
      tip: '安装后可像独立 App 一样使用，查看与保存库存数据仍需保持联网。',
    };
  }

  // 5. macOS Safari
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) {
    return {
      platform: 'macos-safari',
      envLabel: 'macOS · Safari',
      title: '安装到 Mac 程序坞',
      buttonLabel: '安装应用',
      steps: [
        '确保系统为 macOS 14 或更高版本。',
        '点击屏幕顶部 Safari 菜单栏中的「文件」→「添加到程序坞…」。',
        '点击「添加」，即可像独立 Mac 软件一样从程序坞启动。',
      ],
      tip: '安装后将以独立窗口打开，不再混在众多浏览器标签页里。',
    };
  }

  // 6. 桌面 Edge
  if (/Edg\//.test(ua)) {
    return {
      platform: 'desktop-edge',
      envLabel: '电脑 · Edge',
      title: '安装到电脑桌面',
      buttonLabel: '安装应用',
      steps: [
        '点击地址栏最右侧的「安装」小图标，或打开右上角「···」菜单。',
        '选择「应用」→「将此站点作为应用安装」。',
        '确认安装后，即可从电脑桌面直接独立打开。',
      ],
      tip: '安装后支持独立窗口运行，开单与快捷键操作更顺手。',
    };
  }

  // 7. 桌面 Chrome / 其他桌面浏览器
  return {
    platform: 'desktop-other',
    envLabel: '电脑浏览器',
    title: '安装到电脑桌面',
    buttonLabel: '安装应用',
    steps: [
      '点击地址栏右侧的「安装」图标（带下载箭头的电脑图标）。',
      '或点击右上角「⋮」菜单 →「投放、保存和分享」→「将网页安装为应用」。',
      '确认安装后即可像桌面客户端一样独立打开。',
    ],
    tip: '安装后将以独立窗口打开，查看和更新库存数据需保持联网。',
  };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => globalDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isRunningStandalone());
  const [guide] = useState<InstallGuideInfo>(() => detectInstallGuide());

  useEffect(() => {
    const sync = () => {
      setDeferredPrompt(globalDeferredPrompt);
      setIsInstalled(isRunningStandalone());
    };
    promptListeners.add(sync);

    const media = window.matchMedia('(display-mode: standalone)');
    const onMediaChange = () => sync();
    media.addEventListener?.('change', onMediaChange);
    sync();

    return () => {
      promptListeners.delete(sync);
      media.removeEventListener?.('change', onMediaChange);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = deferredPrompt || globalDeferredPrompt;
    if (!promptEvent) return 'unavailable';
    globalDeferredPrompt = null;
    setDeferredPrompt(null);
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        globalInstalled = true;
        setIsInstalled(true);
        notifyListeners();
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS: guide.platform === 'ios-safari' || guide.platform === 'ios-other',
    guide,
    install,
  };
}

export function useOnlineStatus() {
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

  return isOnline;
}
