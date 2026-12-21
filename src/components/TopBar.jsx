import { useEffect, useRef, useState } from 'react';
import { BellPlus, ChevronDown, Lock, LogOut, MonitorSmartphone, ShieldAlert } from 'lucide-react';
import { formatRemainingDuration } from '@shared/billingMath.js';

export const NAV_ITEMS = [
  { id: 'chart', label: '行情主图' },
  { id: 'alerts', label: '警报列表' },
  { id: 'history', label: '触发历史' },
  { id: 'webhooks', label: 'Webhook' },
  { id: 'billing', label: 'USDC 支付' },
];

export function TopBar({
  activeTab,
  onTabChange,
  user,
  authReady,
  hasContextualPrimary = false,
  enabledAlertCount,
  webhookAccess = null,
  onCreateAlert,
  onOpenAuth,
  onOpenSessions,
  onLogout,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <header className="h-14 shrink-0 bg-[#12161C] border-b border-white/[0.08] px-4 md:px-6 flex items-center justify-between gap-4 md:gap-8">
      <button
        type="button"
        onClick={() => onTabChange('chart')}
        className="font-display text-lg font-bold tracking-tight text-[#EAECEF] whitespace-nowrap shrink-0 hover:text-[#F0B90B] transition-colors"
      >
        线警
      </button>

      <nav aria-label="主导航" className="hidden md:flex items-center gap-6 h-full">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative h-full px-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 ${
                active ? 'text-[#EAECEF]' : 'text-[#9AA4B2] hover:text-[#EAECEF]'
              }`}
            >
              <span>{item.label}</span>
              {item.id === 'alerts' && user && enabledAlertCount > 0 && (
                <span className="font-mono text-xs text-[#9AA4B2] tabular-nums">
                  {enabledAlertCount}
                </span>
              )}
              {item.id === 'webhooks' && user && webhookAccess && !webhookAccess.active && (
                <Lock aria-hidden="true" className="w-3 h-3 text-[#76808F] shrink-0" />
              )}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#F0B90B]"
                />
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center gap-3 shrink-0">
        {!authReady ? (
          <div className="h-9 w-24 shrink-0" aria-hidden="true" />
        ) : user ? (
          <>
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="账户与会话菜单"
                className="h-9 px-2.5 rounded-md text-sm text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.04] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <span className="max-w-[120px] sm:max-w-[180px] truncate">{user.email}</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-64 rounded-lg bg-[#181D25] border border-white/[0.12] py-1.5 shadow-xl z-50"
                >
                  <div className="px-3 py-2 border-b border-white/[0.08]">
                    <p className="text-sm font-medium text-[#EAECEF] truncate">{user.email}</p>
                    <p className="text-xs text-[#9AA4B2] mt-0.5">
                      {user.isDemo ? '临时体验会话' : '标准账户'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onTabChange('billing');
                    }}
                    className="w-full px-3 py-2 text-left text-xs hover:bg-white/[0.05] flex items-center justify-between gap-2 border-b border-white/[0.06] transition-colors"
                  >
                    <span className="text-[#9AA4B2] flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-[#76808F]" />
                      <span>Webhook 权限</span>
                    </span>
                    <span
                      className={
                        webhookAccess?.active
                          ? 'font-mono tabular-nums text-[#0ECB81]'
                          : 'text-[#F0B90B] font-medium'
                      }
                    >
                      {webhookAccess?.active
                        ? formatRemainingDuration(webhookAccess.expiresAt)
                        : '未解锁 · 去支付'}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSessions();
                    }}
                    className="w-full px-3 py-2.5 text-left text-sm text-[#EAECEF] hover:bg-white/[0.05] flex items-center gap-2.5 transition-colors"
                  >
                    <MonitorSmartphone className="w-4 h-4 text-[#9AA4B2]" />
                    <span>活跃会话管理</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full px-3 py-2.5 text-left text-sm text-[#F6465D] hover:bg-white/[0.05] flex items-center gap-2.5 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>登出当前设备</span>
                  </button>
                  <div className="px-3 pt-2 pb-1 mt-1 border-t border-white/[0.06] flex items-start gap-2 text-[11px] text-[#9AA4B2] leading-relaxed">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#76808F]" />
                    <span>登出后，授权有效期内已启用的警报仍会在服务端继续评估与推送。</span>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onCreateAlert}
              className={`h-9 px-3.5 rounded-md text-sm font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 ${
                hasContextualPrimary
                  ? 'bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-[#EAECEF]'
                  : 'bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11]'
              }`}
            >
              <BellPlus className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">新建警报</span>
              <span className="sm:hidden">警报</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className={`h-9 px-4 rounded-md text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'chart'
                ? 'bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11] lg:bg-[#181D25] lg:hover:bg-[#1E242E] lg:border lg:border-white/[0.12] lg:text-[#EAECEF]'
                : 'bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-[#EAECEF]'
            }`}
          >
            登录 / 注册
          </button>
        )}
      </div>
    </header>
  );
}

export function MobileNavBar({ activeTab, onTabChange }) {
  return (
    <nav
      aria-label="移动端导航"
      className="md:hidden h-12 shrink-0 bg-[#12161C] border-t border-white/[0.08] grid grid-cols-5"
    >
      {NAV_ITEMS.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onTabChange(item.id)}
            aria-current={active ? 'page' : undefined}
            className={`text-xs font-medium whitespace-nowrap transition-colors flex items-center justify-center border-t-2 ${
              active
                ? 'border-[#F0B90B] text-[#EAECEF]'
                : 'border-transparent text-[#9AA4B2]'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
