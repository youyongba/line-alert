import { useAuth } from '@store/AuthContext.jsx';
import { AuthPanel } from './AuthPanel.jsx';

export function AuthGate({
  hint = '登录或创建临时体验会话后，即可管理警报、触发历史与签名 Webhook。',
  children,
}) {
  const { user, authReady, handleAuthenticated } = useAuth();

  if (!authReady) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-[#9AA4B2]">
        正在恢复会话...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex-1 overflow-y-auto flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-lg bg-[#12161C] border border-white/[0.12]">
          <AuthPanel onAuthenticated={handleAuthenticated} hint={hint} />
        </div>
      </div>
    );
  }

  return children;
}
