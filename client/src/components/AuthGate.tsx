import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import React, { useState } from 'react';
import { api, type AuthMode } from '../api';
import { InstallApp } from './InstallApp';

interface AuthGateProps {
  mode: AuthMode;
  onAuthenticated: (token: string, nextMode: AuthMode) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ mode, onAuthenticated }) => {
  const isSetup = mode === 'unconfigured';
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (isSetup) {
      if (password.length < 4) {
        setError('请设置至少 4 位的访问密码');
        return;
      }
      if (password !== confirmPassword) {
        setError('两次输入的密码不一致，请核对后重试');
        return;
      }
    } else if (!password) {
      setError('请输入访问密码');
      return;
    }

    setSubmitting(true);
    try {
      const res = isSetup
        ? await api.setupAuthPassword(password)
        : await api.login(password);
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(res.token, res.mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : isSetup ? '密码设置失败' : '登录验证失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#F7F8FA] flex flex-col items-center p-4 sm:p-6">
      <div className="w-full max-w-[388px] my-auto py-5 animate-scale-in">
        <div className="surface-card overflow-hidden">
          <div className="px-7 pt-8 pb-5 text-center bg-white">
            <img className="mx-auto mb-4 h-12 w-12 drop-shadow-[0_5px_6px_rgba(217,70,59,0.22)]" src={import.meta.env.BASE_URL + 'icon.svg'} alt="" />
            <h1 className="text-lg font-semibold tracking-[-0.02em] text-[#1F2329]">
              {isSetup ? '首次启用 · 设置访问密码' : '极简进销存'}
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              {isSetup
                ? '为工作台设置全站访问密码，保护商品进价、库存与流水数据安全。'
                : 'SimpleStock'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="px-7 pt-1 pb-7 space-y-4">
            {error && (
              <div className="rounded-lg bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/15">
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="auth-password-input"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                {isSetup ? '设置访问密码' : '访问密码'}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  id="auth-password-input"
                  type={showPassword ? 'text' : 'password'}
                  autoFocus={window.matchMedia('(pointer: fine)').matches}
                  autoComplete={isSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSetup ? '请输入至少 4 位密码' : '输入访问密码'}
                  className="field-input w-full pl-9 pr-10 py-2.5 text-base sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-[#111318] transition-colors cursor-pointer"
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                >
                  {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            {isSetup && (
              <div>
                <label
                  htmlFor="auth-confirm-input"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  确认访问密码
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-confirm-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="再次输入密码确认"
                    className="field-input w-full pl-9 pr-3 py-2.5 text-sm"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary w-full inline-flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-sm font-medium disabled:opacity-50 cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting
                ? isSetup
                  ? '正在保存并进入...'
                  : '正在验证...'
                : isSetup
                ? '保存密码并进入系统'
                : '解锁进入'}
            </button>

            <div className="pt-1 text-center text-[11px] leading-relaxed text-slate-400">
              {isSetup ? (
                <>
                  密码将通过加盐哈希安全存放在数据库中；服务器部署时也可通过环境变量{' '}
                  <code className="rounded bg-[#F1F3F6] px-1 py-0.5 font-mono text-slate-600">
                    ACCESS_PASSWORD
                  </code>{' '}
                  统一覆盖。
                </>
              ) : mode === 'env' ? (
                <>当前由服务器环境变量统一控制访问密码</>
              ) : (
                <>进入工作台后，可在「设置备份」中修改访问密码</>
              )}
            </div>
          </form>
        </div>
        <div className="mt-3"><InstallApp /></div>
      </div>
      {import.meta.env.VITE_HULAB === 'true' && (
        <footer aria-label="网站备案" className="flex flex-wrap justify-center items-center gap-x-3 gap-y-1 text-[11px] text-[#697487]">
          <a className="hover:underline" href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">京ICP备2026089411号-1</a>
          <a className="inline-flex items-center gap-1 hover:underline" href="https://beian.mps.gov.cn/#/query/webSearch?code=11010802051809" target="_blank" rel="noopener noreferrer">
            <img src={import.meta.env.BASE_URL + 'beian.png'} width="13" height="14" alt="" />京公网安备11010802051809号
          </a>
        </footer>
      )}
    </div>
  );
};
