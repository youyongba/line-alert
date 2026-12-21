import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { RealtimeClient } from '@services/wsClient.js';

const RealtimeContext = createContext(null);

export function RealtimeProvider({ children }) {
  const clientRef = useRef(null);
  const listenersRef = useRef(new Set());
  const pendingSubRef = useRef(null);

  useEffect(() => {
    const client = new RealtimeClient();
    clientRef.current = client;

    const unsub = client.onMessage((msg) => {
      for (const listener of listenersRef.current) {
        try {
          listener(msg);
        } catch {
          // isolate subscriber failures
        }
      }
    });

    if (pendingSubRef.current) {
      client.subscribe(pendingSubRef.current.symbol, pendingSubRef.current.interval);
    }
    client.connect();

    return () => {
      unsub();
      client.dispose();
      clientRef.current = null;
    };
  }, []);

  const subscribe = useCallback((symbol, interval) => {
    pendingSubRef.current = { symbol, interval };
    clientRef.current?.subscribe(symbol, interval);
  }, []);

  const onMessage = useCallback((listener) => {
    listenersRef.current.add(listener);
    return () => listenersRef.current.delete(listener);
  }, []);

  const value = useMemo(() => ({ subscribe, onMessage }), [subscribe, onMessage]);

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime() {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error('useRealtime must be used inside RealtimeProvider');
  return ctx;
}
