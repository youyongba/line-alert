export function HistoryFilterBar({
  alerts,
  alertId,
  onAlertChange,
  status,
  onStatusChange,
  total,
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-white/[0.08]">
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          value={alertId}
          onChange={(e) => onAlertChange(e.target.value)}
          aria-label="按警报筛选历史"
          className="h-9 px-3 rounded-md bg-[#12161C] border border-white/[0.1] text-xs text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none max-w-[260px]"
        >
          <option value="">全部警报</option>
          {alerts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.symbol})
            </option>
          ))}
        </select>

        <select
          value={status}
          onChange={(e) => onStatusChange(e.target.value)}
          aria-label="按投递状态筛选"
          className="h-9 px-3 rounded-md bg-[#12161C] border border-white/[0.1] text-xs text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
        >
          <option value="all">全部状态</option>
          <option value="success">发送成功</option>
          <option value="retrying">重试中</option>
          <option value="failed">发送失败</option>
          <option value="suppressed">已抑制（冷却）</option>
          <option value="pending">待发送</option>
        </select>
      </div>

      <p className="text-xs text-[#9AA4B2] font-mono tabular-nums">共 {total} 条记录</p>
    </div>
  );
}
