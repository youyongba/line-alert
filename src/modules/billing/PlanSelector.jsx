import { Check } from 'lucide-react';
import { WEBHOOK_PLANS } from '@shared/constants.js';

export function PlanSelector({ plans = WEBHOOK_PLANS, selectedPlanId, disabled = false, onSelect }) {
  const list = Array.isArray(plans) && plans.length > 0 ? plans : WEBHOOK_PLANS;

  return (
    <div className="space-y-2.5">
      <div
        role="group"
        aria-label="选择 Webhook 解锁套餐"
        className="grid grid-cols-1 md:grid-cols-3 gap-3"
      >
        {list.map((plan) => {
          const selected = plan.id === selectedPlanId;
          return (
            <button
              key={plan.id}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onSelect(plan.id)}
              className={`text-left rounded-lg p-4 border transition-colors flex flex-col justify-between gap-3 ${
                selected
                  ? 'bg-[#181D25] border-[#F0B90B]'
                  : 'bg-[#12161C] border-white/[0.08] hover:border-white/[0.20]'
              } disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#EAECEF]">{plan.name}</span>
                    {plan.recommended && (
                      <span className="text-[11px] font-medium text-[#F0B90B]">推荐</span>
                    )}
                    {plan.savingsLabel && (
                      <span className="text-[11px] font-mono text-[#0ECB81]">
                        {plan.savingsLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#9AA4B2] mt-1 leading-relaxed">{plan.description}</p>
                </div>
                <span
                  aria-hidden="true"
                  className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 mt-0.5 ${
                    selected
                      ? 'bg-[#F0B90B] border-[#F0B90B] text-[#0B0E11]'
                      : 'border-white/[0.22] bg-transparent'
                  }`}
                >
                  {selected && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
              </div>

              <div className="pt-2 border-t border-white/[0.06] flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-semibold tabular-nums text-[#EAECEF]">
                    {plan.priceUsdc}
                  </span>
                  <span className="text-xs font-mono text-[#9AA4B2]">USDC</span>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#76808F]">
                  {plan.durationLabel} · {plan.dailyHint}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <p className="text-xs text-[#9AA4B2] leading-relaxed">
        所有套餐统一通过 <span className="text-[#EAECEF]">Base 主网原生 USDC</span>（
        <span className="font-mono text-[#EAECEF]">USDC.transfer</span>
        ）结算（1 个月套餐为 15 USDC / 30 天），请勿转入 USDT 或其他网络代币；未到期续费将自动累加时长。
      </p>
    </div>
  );
}
