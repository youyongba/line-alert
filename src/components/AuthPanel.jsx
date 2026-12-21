import { useState } from 'react';
import { api, ApiError } from '@services/api.js';

export function AuthPanel({ onAuthenticated, hint, compact = false }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setError('请输入有效的邮箱地址');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      setError('密码长度至少为 8 位');
      return;
    }
    if (!password) {
      setError('请输入密码');
      return;
    }

    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(trimmed, password)
          : await api.register(trimmed, password);
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemo() {
    setError(null);
    setDemoLoading(true);
    try {
      const res = await api.startDemo();
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '创建体验会话失败');
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className={compact ? 'p-4' : 'p-6'}>
      <h2 className="font-display text-lg font-semibold text-[#EAECEF]">
        {mode === 'login' ? '登录线警账户' : '注册新账户'}
      </h2>
      <p className="text-xs text-[#9AA4B2] mt-1 leading-relaxed">
        {hint || '登录后可在 K 线上绘制横线与趋势线、保存警报并配置签名 Webhook。'}
      </p>

      <div className="mt-4 grid grid-cols-2 p-1 rounded-md bg-[#0B0E11] border border-white/[0.08]">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError(null);
          }}
          className={`h-8 rounded text-xs font-medium transition-colors ${
            mode === 'login'
              ? 'bg-[#181D25] text-[#EAECEF]'
              : 'text-[#9AA4B2] hover:text-[#EAECEF]'
          }`}
        >
          登录
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError(null);
          }}
          className={`h-8 rounded text-xs font-medium transition-colors ${
            mode === 'register'
              ? 'bg-[#181D25] text-[#EAECEF]'
              : 'text-[#9AA4B2] hover:text-[#EAECEF]'
          }`}
        >
          注册
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3" noValidate>
        <div>
          <label htmlFor="auth-email" className="block text-xs text-[#9AA4B2] mb-1">
            邮箱地址
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="auth-password" className="block text-xs text-[#9AA4B2] mb-1">
            密码
          </label>
          <input
            id="auth-password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'register' ? '至少 8 位字符' : '请输入密码'}
            className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
          />
        </div>

        {error && (
          <p role="alert" className="text-xs text-[#F6465D] leading-relaxed">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || demoLoading}
          className="w-full h-10 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] disabled:opacity-50 text-[#0B0E11] text-sm font-semibold transition-colors"
        >
          {submitting
            ? mode === 'login'
              ? '登录中...'
              : '注册中...'
            : mode === 'login'
              ? '登录'
              : '创建账户'}
        </button>
      </form>

      <div className="mt-4 pt-4 border-t border-white/[0.08]">
        <button
          type="button"
          onClick={handleDemo}
          disabled={submitting || demoLoading}
          className="w-full h-10 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] disabled:opacity-50 text-[#EAECEF] text-sm font-medium transition-colors"
        >
          {demoLoading ? '正在初始化示例画线...' : '一键体验（含实时示例画线）'}
        </button>
        <p className="text-[11px] text-[#76808F] mt-2 leading-relaxed">
          将为您创建隔离的临时会话，并基于当前币安 BTCUSDT 实时价格生成示例画线、警报与内置测试接收端。
        </p>
      </div>
    </div>
  );
}
