import { X } from 'lucide-react';
import { AuthPanel } from './AuthPanel.jsx';

export function AuthModal({ open, hint, onClose, onAuthenticated }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="登录或注册"
    >
      <div className="relative w-full max-w-md rounded-lg bg-[#12161C] border border-white/[0.12]">
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭登录弹窗"
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-md text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
        <AuthPanel onAuthenticated={onAuthenticated} hint={hint} />
      </div>
    </div>
  );
}
