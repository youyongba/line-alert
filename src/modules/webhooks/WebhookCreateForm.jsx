import { X } from 'lucide-react';

export function WebhookCreateForm({
  name,
  onNameChange,
  url,
  onUrlChange,
  secret,
  onSecretChange,
  onRegenerateSecret,
  formError,
  submitting,
  onSubmit,
  onClose,
}) {
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="rounded-lg bg-[#12161C] border border-white/[0.12] p-5 space-y-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#EAECEF]">添加外部 Webhook 接收端</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="收起添加表单"
          className="w-7 h-7 rounded text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label htmlFor="wh-name" className="block text-xs text-[#9AA4B2] mb-1">
            名称
          </label>
          <input
            id="wh-name"
            type="text"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="例如：交易机器人主接收端"
            className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="wh-url" className="block text-xs text-[#9AA4B2] mb-1">
            接收端 URL（仅限公网 https/http）
          </label>
          <input
            id="wh-url"
            type="url"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="https://hooks.example.com/binance-alert"
            className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm font-mono text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
          />
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="wh-secret" className="text-xs text-[#9AA4B2]">
              签名密钥（保存后不再明文展示）
            </label>
            <button
              type="button"
              onClick={onRegenerateSecret}
              className="text-[11px] text-[#F0B90B] hover:underline"
            >
              随机生成
            </button>
          </div>
          <input
            id="wh-secret"
            type="text"
            value={secret}
            onChange={(e) => onSecretChange(e.target.value)}
            placeholder="至少 6 位"
            className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
          />
        </div>
      </div>

      {formError && (
        <p role="alert" className="text-xs text-[#F6465D] leading-relaxed">
          {formError}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-[#9AA4B2]">
          提交后系统会立即向该 URL 发送带 timestamp、nonce、signature 参数的 GET 验证请求，接收端需返回 HTTP 2xx 且 JSON 包含 {`{"code": 0}`}。
        </p>
        <button
          type="submit"
          disabled={submitting}
          className="h-9 px-4 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] disabled:opacity-50 text-[#0B0E11] text-xs font-semibold whitespace-nowrap shrink-0"
        >
          {submitting ? '保存并验证中...' : '保存并验证'}
        </button>
      </div>
    </form>
  );
}
