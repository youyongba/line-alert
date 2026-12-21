import { useEffect } from 'react';

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-lg bg-[#12161C] border border-white/[0.12] p-5 space-y-4">
        <div>
          <h2 id="confirm-dialog-title" className="font-display text-base font-semibold text-[#EAECEF]">
            {title}
          </h2>
          <p className="text-sm text-[#9AA4B2] mt-2 leading-relaxed">{description}</p>
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="h-9 px-4 rounded-md bg-[#181D25] hover:bg-[#1E242E] text-xs font-medium text-[#EAECEF] disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`h-9 px-4 rounded-md text-xs font-semibold disabled:opacity-50 transition-colors ${
              destructive
                ? 'bg-[#F6465D] hover:bg-[#ff5b71] text-white'
                : 'bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11]'
            }`}
          >
            {busy ? '处理中...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
