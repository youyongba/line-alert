import { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldAlert } from 'lucide-react';

export function PaymentDisclaimerCard({
  accepted = false,
  onToggleAccepted,
  compact = false,
}) {
  const [expanded, setExpanded] = useState(!compact);

  return (
    <div className="rounded-md bg-[#0B0E11] border border-[#F0B90B]/25 p-3.5 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[#EAECEF] font-medium">
          <ShieldAlert className="w-4 h-4 text-[#F0B90B] shrink-0" />
          <span>Base 主网 USDC 链上支付免责声明</span>
        </div>
        {compact && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="text-[11px] text-[#9AA4B2] hover:text-[#EAECEF] inline-flex items-center gap-1 shrink-0"
          >
            <span>{expanded ? '收起条款' : '展开全部条款'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {expanded ? (
        <ul className="space-y-1.5 text-[11px] text-[#9AA4B2] leading-relaxed list-disc pl-4">
          <li>
            <span className="text-[#EAECEF]">链上转账不可逆：</span>
            Base 主网（Chain ID 8453）原生 <span className="font-mono text-[#EAECEF]">USDC.transfer</span> 一经广播上链即无法撤销、拦截或原路退回。
          </li>
          <li>
            <span className="text-[#EAECEF]">严禁跨链或转错代币：</span>
            切勿通过以太坊主网、BSC、Arbitrum、Tron 等其他网络直转，亦勿转入 USDT 或跨链桥接代币；转错网络、合约、地址或未按含 6 位随机尾数的精确金额转账，系统无法自动匹配解锁，由此产生的资产损失需由付款方自行承担。
          </li>
          <li>
            <span className="text-[#EAECEF]">技术服务与责任边界：</span>
            所支付 USDC 仅用于开通本工具 Webhook 出站推送权限时长，不构成任何投资建议、交易保证或收益承诺；因公链拥堵、Gas 不足、第三方钱包异常、用户接收端故障或网络不可抗力引起的延迟或推送中断，本平台不承担连带交易盈亏责任。
          </li>
          <li>
            <span className="text-[#EAECEF]">核销与退款说明：</span>
            每笔交易哈希仅可核销一次；权限自链上确认起即时生效（未到期续费自动顺延），数字服务一经解锁不支持链上退款。
          </li>
        </ul>
      ) : (
        <p className="text-[11px] text-[#9AA4B2] leading-relaxed">
          链上转账不可撤销且不支持退回，请务必确认网络为 Base 主网（8453）、代币为官方原生 USDC 且与订单 6 位小数金额完全一致；本支付仅用于解锁 Webhook 技术推送服务，不承担链上误转及衍生交易损益责任。
        </p>
      )}

      {onToggleAccepted && (
        <label className="pt-2 border-t border-white/[0.06] flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => onToggleAccepted(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 rounded border-white/25 bg-[#12161C] accent-[#F0B90B] shrink-0 cursor-pointer"
          />
          <span className="text-xs text-[#EAECEF] leading-snug">
            我已阅读并同意《Base 主网 USDC 链上支付免责声明》，确认自行核对 Base 主网、USDC 合约、收款地址与精确金额。
          </span>
        </label>
      )}
    </div>
  );
}
