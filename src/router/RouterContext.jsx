import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export const VALID_ROUTES = ['chart', 'alerts', 'history', 'webhooks', 'billing'];
export const DEFAULT_ROUTE = 'chart';

function parseHashRoute() {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0].trim();
  return VALID_ROUTES.includes(raw) ? raw : DEFAULT_ROUTE;
}

const RouterContext = createContext(null);

export function RouterProvider({ children }) {
  const [activeTab, setActiveTab] = useState(() => parseHashRoute());
  const [routeParams, setRouteParams] = useState({});
  const [hasContextualPrimary, setHasContextualPrimary] = useState(false);
  const nonceRef = useRef(1);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHashRoute();
      setActiveTab((prev) => {
        if (prev !== next) {
          setRouteParams({});
          setHasContextualPrimary(false);
        }
        return next;
      });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((tab, params = {}) => {
    const target = VALID_ROUTES.includes(tab) ? tab : DEFAULT_ROUTE;
    const hasParams = params && Object.keys(params).length > 0;
    setHasContextualPrimary(false);
    setActiveTab(target);
    setRouteParams(hasParams ? { ...params, _nonce: nonceRef.current++ } : {});
    const targetHash = target === DEFAULT_ROUTE ? '' : `#/${target}`;
    if (window.location.hash !== targetHash) {
      if (targetHash) {
        window.history.replaceState(null, '', targetHash);
      } else {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      }
    }
  }, []);

  const clearRouteParams = useCallback(() => {
    setRouteParams({});
  }, []);

  const value = useMemo(
    () => ({
      activeTab,
      routeParams,
      navigate,
      clearRouteParams,
      hasContextualPrimary,
      setHasContextualPrimary,
    }),
    [activeTab, routeParams, navigate, clearRouteParams, hasContextualPrimary],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter() {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter must be used inside RouterProvider');
  return ctx;
}

/**
 * Lets the currently active page declare that it renders its own dominant
 * primary action button, so TopBar automatically softens its global CTA.
 */
export function useContextualPrimary(active) {
  const { setHasContextualPrimary } = useRouter();
  useEffect(() => {
    setHasContextualPrimary(Boolean(active));
    return () => setHasContextualPrimary(false);
  }, [active, setHasContextualPrimary]);
}
