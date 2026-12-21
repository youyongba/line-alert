import { ArrowRight, CheckCircle2, Lock, RotateCw, ShieldOff } from 'lucide-react';
import { formatRemainingDuration } from '@shared/billingMath.js';
import { formatDateTime } from '@utils/chartMath.js';

export function WebhookAccessBanner({
  access,
  loading,
  showRenew,
  onToggleRenew,
  onRevokeAccess,
  revoking = false,
  onOpenBilling,
}) {
  const isActive = Boolean(access?.active);
  const wasExpired = !isActive && Boolean(access?.expiresAt);

  return (
    <div className="rounded-lg bg-[#12161C] border border-white/[0.08] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        {isActive ? (
          <CheckCircle2 className="w-4 h-4 text-[#0ECB81] shrink-0 mt-0.5 sm:mt-0" />
        ) : (
          <Lock className="w-4 h-4 text-[#F0B90B] shrink-0 mt-0.5 sm:mt-0" />
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="text-sm font-medium text-[#EAECEF]">
              {loading
                ? '正在检查 Webhook 权限...'
                : isActive
                  ? 'Webhook 权限已解锁'
                  : wasExpired
                    ? 'Webhook 权限已过期'
                    : 'Webhook 权限未解锁'}
            </span>
            {isActive && access.expiresAt && (
              <span className="text-xs font-mono tabular-nums text-[#0ECB81]">
                {formatRemainingDuration(access.expiresAt)}
              </span>
            )}
          </div>
          <p className="text-xs text-[#9AA4B2] mt-0.5">
            {isActive && access.expiresAt ? (
              <>
                有效期至{' '}
                <span className="font-mono tabular-nums text-[#EAECEF]">
                  {formatDateTime(access.expiresAt)}
                </span>{' '}
                · 提前续费将在当前到期时间基础上自动累加
              </>
            ) : wasExpired ? (
              <>
                上次授权已于{' '}
                <span className="font-mono tabular-nums text-[#EAECEF]">
                  {formatDateTime(access.expiresAt)}
                </span>{' '}
                到期；到期期间警报仍会记录触发但不会发送 Webhook 推送，续费后立即恢复。
              </>
            ) : (
              '通过 Base 主网原生 USDC.transfer 直转即可解锁添加 Webhook、验证接收端及警报出站推送功能。'
            )}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {isActive ? (
          <>
            {onToggleRenew && (
              <button
                type="button"
                onClick={onToggleRenew}
                aria-expanded={showRenew}
                className="h-8 px-3 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs font-medium text-[#EAECEF] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#F0B90B]" />
                <span>{showRenew ? '收起续费' : '续费 / 延长'}</span>
              </button>
            )}
            {onRevokeAccess && (
              <button
                type="button"
                disabled={revoking}
                onClick={onRevokeAccess}
                className="h-8 px-3 rounded-md bg-[#181D25] hover:bg-[#F6465D]/10 border border-white/[0.12] hover:border-[#F6465D]/40 text-xs font-medium text-[#9AA4B2] hover:text-[#F6465D] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
              >
                <ShieldOff className="w-3.5 h-3.5" />
                <span>{revoking ? '取消中...' : '取消权限'}</span>
              </button>
            )}
            {onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="h-8 px-3 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs font-medium text-[#9AA4B2] hover:text-[#EAECEF] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <span>支付管理</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </>
        ) : (
          <>
            <span className="text-xs font-mono text-[#76808F] whitespace-nowrap shrink-0">
              Base 主网 · USDC.transfer
            </span>
            {onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="h-8 px-3 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs font-medium text-[#EAECEF] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <span>订单与支付管理</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
