import { useCallback, useEffect, useRef, useState } from 'react';
import { isValidEvmAddress, isValidTxHash } from '@shared/billingMath.js';
import { api, ApiError } from '@services/api.js';
import {
  connectWallet,
  connectWalletConnect,
  copyText,
  disconnectWalletConnect,
  getWalletConnectSession,
  getWalletErrorMessage,
  hasInjectedWallet,
  sendUsdcTransfer,
} from './walletClient.js';

const MAX_AUTO_POLLS = 10;
const AUTO_POLL_INTERVAL_MS = 3000;

export function useBillingController({
  config,
  activeOrder,
  onOrderUpdated,
  onReloadBilling,
  onUnlocked,
  onNotify,
}) {
  const existingWc = getWalletConnectSession();
  const [selectedPlanId, setSelectedPlanId] = useState(activeOrder?.planId || '7d');
  const [payerAddress, setPayerAddress] = useState(existingWc?.account || '');
  const [walletAccount, setWalletAccount] = useState(existingWc?.account || null);
  const [walletType, setWalletType] = useState(existingWc ? 'walletconnect' : null);
  const [walletBusy, setWalletBusy] = useState(false);

  const [wcModalOpen, setWcModalOpen] = useState(false);
  const [wcModalMode, setWcModalMode] = useState('wc');
  const [wcUri, setWcUri] = useState('');
  const [wcConnecting, setWcConnecting] = useState(false);
  const [wcError, setWcError] = useState(null);

  const [txHash, setTxHash] = useState('');
  const [disclaimerAccepted, setDisclaimerAccepted] = useState(false);
  const [creating, setCreating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [polling, setPolling] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState(null);
  const [statusHint, setStatusHint] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const walletAvailable = hasInjectedWallet();
  const pollTimerRef = useRef(null);
  const copyTimerRef = useRef(null);
  const wcAbortRef = useRef(null);
  const expiredReloadedIdRef = useRef(null);
  const mountedRef = useRef(true);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setPolling(false);
  }, []);

  const abortWcConnect = useCallback(() => {
    if (wcAbortRef.current) {
      wcAbortRef.current.abort();
      wcAbortRef.current = null;
    }
    setWcConnecting(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (wcAbortRef.current) wcAbortRef.current.abort();
    };
  }, []);

  useEffect(() => {
    if (activeOrder?.planId) {
      setSelectedPlanId(activeOrder.planId);
    }
    stopPolling();
    setError(null);
    setStatusHint(null);
    setTxHash('');
  }, [activeOrder?.id, activeOrder?.planId, stopPolling]);

  useEffect(() => {
    if (!activeOrder) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= activeOrder.expiresAt && expiredReloadedIdRef.current !== activeOrder.id) {
        expiredReloadedIdRef.current = activeOrder.id;
        void onReloadBilling();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeOrder?.id, activeOrder?.expiresAt, onReloadBilling]);

  const handleCopy = useCallback(
    async (key, text, label) => {
      const ok = await copyText(text);
      if (ok) {
        setCopiedKey(key);
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) setCopiedKey(null);
        }, 1800);
        onNotify(`已复制${label}`);
      } else {
        onNotify('复制失败，请手动选中复制', 'error');
      }
    },
    [onNotify],
  );

  const handleConnectWallet = useCallback(async () => {
    setError(null);
    setWalletBusy(true);
    try {
      const { account } = await connectWallet();
      if (!mountedRef.current) return;
      setWalletAccount(account);
      setWalletType('injected');
      if (!payerAddress.trim()) {
        setPayerAddress(account);
      }
      onNotify('已连接浏览器钱包');
    } catch (err) {
      if (mountedRef.current) setError(getWalletErrorMessage(err));
    } finally {
      if (mountedRef.current) setWalletBusy(false);
    }
  }, [payerAddress, onNotify]);

  const runVerify = useCallback(
    async (orderId, rawHash, attempt = 0) => {
      const trimmed = rawHash.trim();
      if (!isValidTxHash(trimmed)) {
        setError('交易哈希格式无效，请输入 0x 开头的 64 位十六进制哈希');
        return;
      }
      stopPolling();
      setError(null);
      setVerifying(true);
      try {
        const res = await api.verifyBillingOrder(orderId, trimmed);
        if (!mountedRef.current) return;
        if (res.ok) {
          setStatusHint(null);
          setTxHash('');
          onUnlocked({ order: res.order, access: res.access });
          return;
        }
        if (res.retryable) {
          const nextAttempt = attempt + 1;
          if (nextAttempt <= MAX_AUTO_POLLS) {
            setStatusHint(`${res.error}（将在 3 秒后自动重试 ${nextAttempt}/${MAX_AUTO_POLLS}）`);
            setPolling(true);
            pollTimerRef.current = window.setTimeout(() => {
              if (mountedRef.current) {
                void runVerify(orderId, trimmed, nextAttempt);
              }
            }, AUTO_POLL_INTERVAL_MS);
          } else {
            setStatusHint(`${res.error}。可稍后再次点击“验证并解锁”。`);
          }
          return;
        }
        setError(res.error || '链上验证未通过');
      } catch (err) {
        if (mountedRef.current) {
          setStatusHint(null);
          setError(err instanceof ApiError ? err.message : '链上验证请求失败');
        }
      } finally {
        if (mountedRef.current) setVerifying(false);
      }
    },
    [stopPolling, onUnlocked],
  );

  const payWithWallet = useCallback(
    async ({ type, accountOverride = null }) => {
      if (!activeOrder) return;
      setError(null);
      setStatusHint(
        type === 'walletconnect' ? '正在向手机钱包发送 Base 主网 USDC 转账确认请求...' : null,
      );
      stopPolling();
      setWalletBusy(true);
      try {
        const { txHash: sentHash, from } = await sendUsdcTransfer({
          walletType: type,
          from: accountOverride || (walletType === type ? walletAccount : null) || activeOrder.payerAddress || null,
          usdcContract: activeOrder.tokenContract || config.usdcContract,
          recipientAddress: activeOrder.recipientAddress || config.recipientAddress,
          amountUnits: activeOrder.expectedAmountUnits,
        });
        if (!mountedRef.current) return;
        setWalletAccount(from);
        setWalletType(type);
        setTxHash(sentHash);
        setStatusHint('交易已广播至 Base 主网，正在向服务端查询链上回执...');
        await runVerify(activeOrder.id, sentHash, 0);
      } catch (err) {
        if (mountedRef.current) {
          setStatusHint(null);
          setError(getWalletErrorMessage(err));
        }
      } finally {
        if (mountedRef.current) setWalletBusy(false);
      }
    },
    [
      activeOrder,
      walletType,
      walletAccount,
      config.usdcContract,
      config.recipientAddress,
      stopPolling,
      runVerify,
    ],
  );

  const handleToggleDisclaimer = useCallback(
    (checked) => {
      setDisclaimerAccepted(Boolean(checked));
      if (checked && error && error.includes('免责声明')) {
        setError(null);
      }
    },
    [error],
  );

  const requireDisclaimer = useCallback(() => {
    if (disclaimerAccepted) return true;
    setError('请先阅读并勾选确认《Base 主网 USDC 链上支付免责声明》');
    return false;
  }, [disclaimerAccepted]);

  const handleWalletPay = useCallback(async () => {
    if (!requireDisclaimer()) return;
    await payWithWallet({ type: 'injected' });
  }, [requireDisclaimer, payWithWallet]);

  const startWalletConnectFlow = useCallback(
    async (autoPay = false) => {
      const projectId = config?.walletConnectProjectId;
      if (!projectId) {
        setWcUri('');
        setWcError(null);
        setWcConnecting(false);
        return;
      }

      abortWcConnect();
      const controller = new AbortController();
      wcAbortRef.current = controller;
      setWcUri('');
      setWcError(null);
      setWcConnecting(true);

      try {
        const session = await connectWalletConnect({
          projectId,
          signal: controller.signal,
          onDisplayUri: (uri) => {
            if (mountedRef.current && !controller.signal.aborted) {
              setWcUri(uri);
            }
          },
          onDisconnect: () => {
            if (!mountedRef.current) return;
            setWalletAccount(null);
            setWalletType((prev) => (prev === 'walletconnect' ? null : prev));
          },
        });
        if (!mountedRef.current || controller.signal.aborted) return;

        setWalletAccount(session.account);
        setWalletType('walletconnect');
        setPayerAddress((prev) => (prev.trim() ? prev : session.account));
        setWcModalOpen(false);
        setWcUri('');
        setWcError(null);
        onNotify('已连接 WalletConnect 手机钱包');

        if (autoPay && activeOrder) {
          await payWithWallet({ type: 'walletconnect', accountOverride: session.account });
        }
      } catch (err) {
        if (!mountedRef.current || controller.signal.aborted) return;
        setWcError(getWalletErrorMessage(err));
      } finally {
        if (wcAbortRef.current === controller) {
          wcAbortRef.current = null;
        }
        if (mountedRef.current) {
          setWcConnecting(false);
        }
      }
    },
    [config?.walletConnectProjectId, abortWcConnect, onNotify, activeOrder, payWithWallet],
  );

  const handleOpenMobileModal = useCallback(
    ({ autoPay = false, mode = 'wc' } = {}) => {
      if (activeOrder && !requireDisclaimer()) return;
      setError(null);
      setWcError(null);
      setWcModalMode(mode);
      setWcModalOpen(true);
      if (mode === 'wc' && config?.walletConnectProjectId) {
        void startWalletConnectFlow(autoPay);
      }
    },
    [activeOrder, requireDisclaimer, config?.walletConnectProjectId, startWalletConnectFlow],
  );

  const handleWalletConnectPay = useCallback(async () => {
    if (activeOrder && !requireDisclaimer()) return;
    const existing = getWalletConnectSession();
    if (walletType === 'walletconnect' && existing) {
      await payWithWallet({ type: 'walletconnect', accountOverride: existing.account });
      return;
    }
    handleOpenMobileModal({ autoPay: Boolean(activeOrder), mode: 'wc' });
  }, [activeOrder, requireDisclaimer, walletType, payWithWallet, handleOpenMobileModal]);

  const handleWcModalModeChange = useCallback(
    (nextMode) => {
      setWcModalMode(nextMode);
      if (nextMode === 'wc' && config?.walletConnectProjectId && !wcUri && !wcConnecting) {
        void startWalletConnectFlow(Boolean(activeOrder));
      }
    },
    [config?.walletConnectProjectId, wcUri, wcConnecting, startWalletConnectFlow, activeOrder],
  );

  const handleCloseWcModal = useCallback(() => {
    abortWcConnect();
    setWcModalOpen(false);
    setWcUri('');
    setWcError(null);
  }, [abortWcConnect]);

  const handleDisconnectWallet = useCallback(async () => {
    if (walletType === 'walletconnect') {
      await disconnectWalletConnect();
    }
    if (!mountedRef.current) return;
    setWalletAccount(null);
    setWalletType(null);
    onNotify('已断开手机钱包连接');
  }, [walletType, onNotify]);

  const handleCreateOrder = useCallback(async () => {
    if (!requireDisclaimer()) return;
    setError(null);
    setStatusHint(null);
    const trimmedPayer = payerAddress.trim();
    if (trimmedPayer && !isValidEvmAddress(trimmedPayer)) {
      setError('付款钱包地址格式无效（需为 0x 开头的 40 位十六进制地址）');
      return;
    }
    setCreating(true);
    try {
      const res = await api.createBillingOrder({
        planId: selectedPlanId,
        payerAddress: trimmedPayer || undefined,
      });
      if (!mountedRef.current) return;
      onOrderUpdated(res.order);
      if (res.reused) {
        onNotify('已复用当前未过期的同套餐支付订单');
      } else {
        onNotify('已创建支付订单，请按精确金额完成 Base 主网 USDC 转账');
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiError ? err.message : '创建支付订单失败');
      }
    } finally {
      if (mountedRef.current) setCreating(false);
    }
  }, [requireDisclaimer, payerAddress, selectedPlanId, onOrderUpdated, onNotify]);

  const handleVerify = useCallback(
    async (e) => {
      if (e) e.preventDefault();
      if (!activeOrder) return;
      await runVerify(activeOrder.id, txHash, 0);
    },
    [activeOrder, txHash, runVerify],
  );

  const handleCancelOrder = useCallback(async () => {
    if (!activeOrder) return;
    stopPolling();
    setError(null);
    setStatusHint(null);
    setCancelling(true);
    try {
      const res = await api.cancelBillingOrder(activeOrder.id);
      if (!mountedRef.current) return;
      onOrderUpdated(res.order);
      onNotify('已取消该待支付订单');
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiError ? err.message : '取消订单失败');
      }
    } finally {
      if (mountedRef.current) setCancelling(false);
    }
  }, [activeOrder, stopPolling, onOrderUpdated, onNotify]);

  const handleTxHashChange = useCallback(
    (value) => {
      setTxHash(value);
      if (polling) stopPolling();
      if (error) setError(null);
    },
    [polling, stopPolling, error],
  );

  return {
    selectedPlanId,
    setSelectedPlanId,
    payerAddress,
    setPayerAddress,
    walletAccount,
    walletType,
    walletAvailable,
    walletBusy,
    wcModalOpen,
    wcModalMode,
    wcUri,
    wcConnecting,
    wcError,
    txHash,
    handleTxHashChange,
    disclaimerAccepted,
    handleToggleDisclaimer,
    creating,
    verifying,
    polling,
    stopPolling,
    cancelling,
    error,
    statusHint,
    copiedKey,
    now,
    handleCopy,
    handleConnectWallet,
    handleWalletPay,
    handleWalletConnectPay,
    handleOpenMobileModal,
    handleWcModalModeChange,
    handleCloseWcModal,
    handleDisconnectWallet,
    retryWalletConnect: () => void startWalletConnectFlow(Boolean(activeOrder)),
    handleCreateOrder,
    handleVerify,
    handleCancelOrder,
  };
}
