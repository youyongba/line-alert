import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api, ApiError } from '@services/api.js';
import { formatDateTime } from '@utils/chartMath.js';

export function SessionsModal({ open, onClose, onLoggedOut }) {
  const [sessions, setSessions] = useState([]);
  const [sysConfig, setSysConfig] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    api
      .listSessions()
      .then((res) => {
        setSessions(res.sessions);
        setSysConfig(res.config);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : '加载会话列表失败');
      })
      .finally(() => setLoading(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleRevoke(id) {
    setBusyId(id);
    setError(null);
    try {
      const res = await api.revokeSession(id);
      if (res.revokedCurrent) {
        onClose();
        onLoggedOut('已吊销当前会话并退出登录');
        return;
      }
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '吊销会话失败');
    } finally {
      setBusyId(null);
    }
  }

  async function handleLogoutAll() {
    setBusyId('all');
    setError(null);
    try {
      await api.logoutAll();
      onClose();
      onLoggedOut('已登出所有设备，您的活跃警报仍将在服务端继续运行');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sessions-modal-title"
    >
      <div className="w-full max-w-xl rounded-lg bg-[#12161C] border border-white/[0.12] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div>
            <h2 id="sessions-modal-title" className="font-display text-base font-semibold text-[#EAECEF]">
              活跃会话管理
            </h2>
            {sysConfig && (
              <p className="text-xs text-[#9AA4B2] mt-0.5 tabular-nums">
                当前策略：{sysConfig.sessionPolicy === 'single' ? '单端登录' : `多端登录（最多 ${sysConfig.maxActiveSessions} 个活跃会话）`} · Access Token 有效期 {Math.round(sysConfig.accessTokenTtlSec / 60)} 分钟
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭会话管理"
            className="w-8 h-8 rounded-md text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[60vh] overflow-y-auto space-y-3">
          {error && (
            <p role="alert" className="text-xs text-[#F6465D]">
              {error}
            </p>
          )}
          {loading ? (
            <div className="space-y-2">
              <div className="h-14 rounded-md bg-white/[0.04] animate-pulse" />
              <div className="h-14 rounded-md bg-white/[0.04] animate-pulse" />
            </div>
          ) : sessions.length === 0 ? (
            <p className="text-sm text-[#9AA4B2] py-6 text-center">暂无活跃会话</p>
          ) : (
            <ul className="divide-y divide-white/[0.08] border border-white/[0.08] rounded-md">
              {sessions.map((s) => (
                <li key={s.id} className="px-4 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm text-[#EAECEF]">
                      <span className="truncate font-medium">
                        {s.userAgent.length > 52 ? `${s.userAgent.slice(0, 52)}...` : s.userAgent}
                      </span>
                      {s.isCurrent && (
                        <span className="text-xs font-medium text-[#0ECB81] shrink-0">当前设备</span>
                      )}
                    </div>
                    <p className="text-xs text-[#9AA4B2] mt-1 font-mono tabular-nums">
                      IP {s.ip} · 登录于 {formatDateTime(s.createdAt)} · 最近活跃 {formatDateTime(s.lastUsedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => handleRevoke(s.id)}
                    className="h-8 px-3 rounded text-xs font-medium text-[#F6465D] hover:bg-[#F6465D]/10 disabled:opacity-50 shrink-0 transition-colors"
                  >
                    {busyId === s.id ? '处理中...' : '吊销'}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="text-xs text-[#9AA4B2] leading-relaxed">
            吊销会话后，对应 Access Token 会立即加入黑名单直至自然过期，Refresh Token 同步失效。已启用的警报独立运行于服务端，不受登出影响。
          </p>
        </div>

        <div className="px-5 py-3.5 border-t border-white/[0.08] flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={busyId !== null || sessions.length === 0}
            onClick={handleLogoutAll}
            className="h-9 px-3.5 rounded-md border border-[#F6465D]/40 text-[#F6465D] hover:bg-[#F6465D]/10 disabled:opacity-50 text-xs font-medium transition-colors"
          >
            {busyId === 'all' ? '正在登出...' : '登出所有设备'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-md bg-[#181D25] hover:bg-[#1E242E] text-[#EAECEF] text-xs font-medium transition-colors"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
