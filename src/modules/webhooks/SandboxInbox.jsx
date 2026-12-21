import { RefreshCw, ShieldCheck } from 'lucide-react';
import { formatDateTime } from '@utils/chartMath.js';

export function SandboxInbox({ webhook, deliveries, loading, onRefresh }) {
  if (!webhook) return null;

  return (
    <div className="rounded-lg bg-[#12161C] border border-white/[0.08] overflow-hidden">
      <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#EAECEF]">
            测试接收端收件箱 · {webhook.name}
          </h2>
          <p className="text-[11px] text-[#9AA4B2] mt-0.5">
            展示该沙箱接收端收到的 GET 签名验证与 POST 警报推送原文及独立 SHA-1 验真结果。
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="h-8 px-3 rounded bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.1] text-xs text-[#EAECEF] inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>刷新</span>
        </button>
      </div>
      <div className="divide-y divide-white/[0.06] max-h-[380px] overflow-y-auto">
        {loading ? (
          <p className="p-5 text-xs text-[#9AA4B2]">加载收件箱...</p>
        ) : deliveries.length === 0 ? (
          <p className="p-5 text-xs text-[#9AA4B2]">暂无接收记录</p>
        ) : (
          deliveries.map((d) => (
            <div key={d.id} className="p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 font-mono">
                  <span
                    className={
                      d.method === 'POST'
                        ? 'text-[#F0B90B] font-semibold'
                        : 'text-[#38BDF8] font-semibold'
                    }
                  >
                    {d.method}
                  </span>
                  <span className={d.responseStatus < 300 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                    HTTP {d.responseStatus}
                  </span>
                  <span className="font-sans text-[#0ECB81] inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {d.signatureValid ? 'SHA-1 签名验真通过' : '签名无效'}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[#9AA4B2] tabular-nums">
                  {formatDateTime(d.receivedAt, true)}
                </span>
              </div>
              <p className="font-mono text-[11px] text-[#9AA4B2] break-all">
                ?timestamp={d.query.timestamp}&nonce={d.query.nonce}&signature={d.query.signature}
              </p>
              {d.body !== null && (
                <pre className="p-3 rounded bg-[#0B0E11] border border-white/[0.06] text-[11px] font-mono text-[#EAECEF] overflow-x-auto leading-relaxed">
                  {JSON.stringify(d.body, null, 2)}
                </pre>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
