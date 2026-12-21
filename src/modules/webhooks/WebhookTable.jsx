import { Inbox, RefreshCw, Trash2 } from 'lucide-react';
import { formatDateTime } from '@utils/chartMath.js';

export function WebhookTable({
  webhooks,
  loading,
  busyId,
  locked = false,
  onSelectInbox,
  onToggleFailMode,
  onVerify,
  onDelete,
}) {
  return (
    <div className="rounded-lg bg-[#12161C] border border-white/[0.08] overflow-x-auto">
      {loading ? (
        <div className="p-6 space-y-3">
          <div className="h-10 rounded bg-white/[0.04] animate-pulse" />
        </div>
      ) : webhooks.length === 0 ? (
        <div className="py-14 px-6 text-center space-y-2">
          <p className="text-sm font-medium text-[#EAECEF]">暂无 Webhook 目标</p>
          <p className="text-xs text-[#9AA4B2]">
            添加外部接收端地址，或先点击“创建内置测试接收端”体验完整的 SHA-1 签名验真与 Payload 推送。
          </p>
        </div>
      ) : (
        <table className="w-full text-left border-collapse min-w-[820px]">
          <thead>
            <tr className="border-b border-white/[0.08] text-xs text-[#9AA4B2] whitespace-nowrap">
              <th className="py-3 px-4 font-medium">名称</th>
              <th className="py-3 px-3 font-medium">脱敏目标</th>
              <th className="py-3 px-3 font-medium">验证状态</th>
              <th className="py-3 px-3 font-medium">最近错误信息</th>
              <th className="py-3 px-3 font-medium text-right">验证时间</th>
              <th className="py-3 px-4 font-medium text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06] text-xs">
            {webhooks.map((w) => (
              <tr key={w.id} className="hover:bg-white/[0.02]">
                <td className="py-3 px-4 font-medium text-[#EAECEF]">
                  {w.name}
                  {w.isSandbox && (
                    <span className="text-[11px] font-normal text-[#38BDF8] ml-2">
                      {w.sandboxFailMode ? '沙箱 · 模拟500' : '沙箱'}
                    </span>
                  )}
                </td>
                <td className="py-3 px-3 font-mono text-[#9AA4B2]">{w.urlMasked}</td>
                <td className="py-3 px-3 whitespace-nowrap">
                  <span
                    className={
                      w.verified ? 'text-[#0ECB81] font-medium' : 'text-[#F6465D] font-medium'
                    }
                  >
                    {w.verified ? '已验证' : '未验证'}
                  </span>
                </td>
                <td className="py-3 px-3 max-w-[260px] text-[#9AA4B2]">
                  <span className="truncate block" title={w.lastError || ''}>
                    {w.lastError || '—'}
                  </span>
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-[#9AA4B2] whitespace-nowrap">
                  {w.verifiedAt ? formatDateTime(w.verifiedAt).slice(5) : '—'}
                </td>
                <td className="py-3 px-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    {w.isSandbox && (
                      <>
                        <button
                          type="button"
                          onClick={() => onSelectInbox(w.id)}
                          className="h-8 px-2.5 rounded text-xs text-[#38BDF8] hover:bg-[#38BDF8]/10 inline-flex items-center gap-1"
                        >
                          <Inbox className="w-3.5 h-3.5" />
                          <span>收件箱</span>
                        </button>
                        <button
                          type="button"
                          disabled={locked || busyId === w.id}
                          title={locked ? '请先解锁 Webhook 权限' : undefined}
                          onClick={() => onToggleFailMode(w)}
                          className="h-8 px-2.5 rounded text-xs text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {w.sandboxFailMode ? '恢复 200' : '模拟 500'}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={locked || busyId === w.id}
                      title={locked ? '请先解锁 Webhook 权限' : undefined}
                      onClick={() => onVerify(w.id)}
                      aria-label={`重新验证 ${w.name}`}
                      className="h-8 px-2.5 rounded text-xs text-[#EAECEF] hover:bg-white/[0.06] inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>验证</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === w.id}
                      onClick={() => onDelete(w)}
                      aria-label={`删除 Webhook ${w.name}`}
                      className="w-8 h-8 rounded text-[#F6465D] hover:bg-[#F6465D]/10 inline-flex items-center justify-center disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
