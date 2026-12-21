const SIGNATURE_SNIPPET = `const expected = crypto
  .createHash('sha1')
  .update([timestamp, nonce, secret].sort().join(''))
  .digest('hex');`;

export function WebhookSpecCard() {
  return (
    <div className="rounded-lg bg-[#12161C] border border-white/[0.08] p-5 space-y-2.5">
      <h2 className="text-sm font-semibold text-[#EAECEF]">签名验真与重试说明</h2>
      <p className="text-xs text-[#9AA4B2] leading-relaxed">
        每次 GET 验证与 POST 推送都会在请求 URL 中附加{' '}
        <code className="font-mono text-[#EAECEF]">timestamp</code>、
        <code className="font-mono text-[#EAECEF]">nonce</code>、
        <code className="font-mono text-[#EAECEF]">signature</code> 查询参数。接收端将{' '}
        <code className="font-mono text-[#EAECEF]">timestamp</code>、
        <code className="font-mono text-[#EAECEF]">nonce</code> 与{' '}
        <code className="font-mono text-[#EAECEF]">secret</code> 按字典序排序后直接拼接，计算 SHA-1（小写十六进制）并与{' '}
        <code className="font-mono text-[#EAECEF]">signature</code> 比对。推送失败（超时、非 2xx 或连接异常）时按 1s、5s、30s 退避最多重试 3 次；重试耗尽后记录失败但不会自动禁用警报。
      </p>
      <pre className="p-3 rounded bg-[#0B0E11] border border-white/[0.06] text-[11px] font-mono text-[#EAECEF] overflow-x-auto">
        {SIGNATURE_SNIPPET}
      </pre>
    </div>
  );
}
