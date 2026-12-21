import { X } from 'lucide-react';

export function ToastStack({ toasts, onDismiss }) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-16 md:bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto px-3.5 py-2.5 rounded-md border text-xs leading-relaxed shadow-xl flex items-start justify-between gap-2.5 ${
            t.tone === 'error'
              ? 'bg-[#1F1215] border-[#F6465D]/40 text-[#EAECEF]'
              : t.tone === 'trigger'
                ? 'bg-[#1D1A10] border-[#F0B90B]/50 text-[#EAECEF]'
                : 'bg-[#181D25] border-white/[0.12] text-[#EAECEF]'
          }`}
        >
          <span>{t.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="关闭提示"
            className="text-[#9AA4B2] hover:text-[#EAECEF] shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
