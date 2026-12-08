import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// 自动注册并更新 Service Worker（PWA 静态缓存 + /api NetworkOnly）
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(<App />);
