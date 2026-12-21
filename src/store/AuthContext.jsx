import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_SYSTEM_CONFIG } from '@shared/constants.js';
import { api, refreshSession } from '@services/api.js';
import { useRouter } from '@router/RouterContext.jsx';
import { useToast } from './ToastContext.jsx';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [sysConfig, setSysConfig] = useState(DEFAULT_SYSTEM_CONFIG);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authHint, setAuthHint] = useState(null);
  const [sessionsOpen, setSessionsOpen] = useState(false);

  // Restore session silently via HttpOnly refresh cookie on initial load
  useEffect(() => {
    let cancelled = false;
    refreshSession()
      .then((res) => {
        if (cancelled) return;
        if (res) {
          setUser(res.user);
          setSysConfig(res.config);
        } else {
          api
            .getConfig()
            .then((cfg) => {
              if (!cancelled) setSysConfig(cfg);
            })
            .catch(() => {});
        }
      })
      .finally(() => {
        if (!cancelled) setAuthReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openAuthModal = useCallback((hint = null) => {
    setAuthHint(hint);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const requireAuth = useCallback(
    (hint) => {
      if (user) return true;
      setAuthHint(hint || '请先登录或创建体验会话。');
      setAuthModalOpen(true);
      return false;
    },
    [user],
  );

  const handleAuthenticated = useCallback(
    (res) => {
      setUser(res.user);
      setSysConfig(res.config);
      setAuthModalOpen(false);
      setAuthHint(null);
      notify(
        res.user.isDemo
          ? '已进入临时体验会话，示例画线与警报已就绪'
          : `欢迎回来，${res.user.email}`,
      );
    },
    [notify],
  );

  const clearSession = useCallback(
    (message) => {
      setUser(null);
      if (message) {
        navigate('chart');
        notify(message);
      }
    },
    [navigate, notify],
  );

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
    navigate('chart');
    notify('已登出当前设备，您的活跃警报仍会在服务端继续评估');
  }, [navigate, notify]);

  const openSessions = useCallback(() => setSessionsOpen(true), []);
  const closeSessions = useCallback(() => setSessionsOpen(false), []);

  const value = useMemo(
    () => ({
      user,
      authReady,
      sysConfig,
      authModalOpen,
      authHint,
      openAuthModal,
      closeAuthModal,
      requireAuth,
      handleAuthenticated,
      logout,
      clearSession,
      sessionsOpen,
      openSessions,
      closeSessions,
    }),
    [
      user,
      authReady,
      sysConfig,
      authModalOpen,
      authHint,
      openAuthModal,
      closeAuthModal,
      requireAuth,
      handleAuthenticated,
      logout,
      clearSession,
      sessionsOpen,
      openSessions,
      closeSessions,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
