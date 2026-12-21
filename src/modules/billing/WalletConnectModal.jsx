import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import { buildMobileWalletLinks } from '@shared/billingMath.js';
import { generateQrDataUrl } from './walletClient.js';

export function WalletConnectModal({
  open,
  mode,
  onModeChange,
  hasProjectId,
  wcUri,
  wcConnecting,
  wcError,
  activeOrder,
  paymentUri,
  copiedKey,
  onCopy,
  onRetryWc,
  onClose,
}) {
  const [wcQrDataUrl, setWcQrDataUrl] = useState(null);
  const [eipQrDataUrl, setEipQrDataUrl] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    let active = true;
    if (!open || !wcUri) {
      setWcQrDataUrl(null);
      return undefined;
    }
    void generateQrDataUrl(wcUri)
      .then((url) => {
        if (active) setWcQrDataUrl(url);
      })
      .catch(() => {
        if (active) setWcQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [open, wcUri]);

  useEffect(() => {
    let active = true;
    if (!open || !paymentUri) {
      setEipQrDataUrl(null);
      return undefined;
    }
    void generateQrDataUrl(paymentUri)
      .then((url) => {
        if (active) setEipQrDataUrl(url);
      })
      .catch(() => {
        if (active) setEipQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [open, paymentUri]);

  const walletLinks = useMemo(() => buildMobileWalletLinks(wcUri), [wcUri]);

  if (!open) return null;

  const canShowEip681 = Boolean(activeOrder && paymentUri);
  const effectiveMode = mode === 'eip681' && canShowEip681 ? 'eip681' : 'wc';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wc-modal-title"
    >
      <div className="w-full max-w-lg rounded-lg bg-[#12161C] border border-white/[0.12] overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Smartphone className="w-4 h-4 text-[#F0B90B] shrink-0" />
            <h2 id="wc-modal-title" className="font-display text-base font-semibold text-[#EAECEF] truncate">
              {activeOrder ? '手机钱包支付（Base 主网 USDC）' : '连接手机钱包（WalletConnect v2）'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭手机钱包弹窗"
            className="w-8 h-8 rounded-md text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {activeOrder && (
            <div className="rounded-md bg-[#0B0E11] border border-[#F0B90B]/25 px-3 py-2 text-[11px] text-[#9AA4B2] leading-relaxed">
              <span className="text-[#F0B90B] font-medium">免责提示：</span>
              链上转账不可撤销且不退不换，请确认手机钱包网络为 <span className="text-[#EAECEF]">Base 主网（8453）</span>、代币为 <span className="text-[#EAECEF]">USDC</span> 且金额与订单完全一致。
            </div>
          )}

          {canShowEip681 && (
            <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="手机钱包支付方式">
              <button
                type="button"
                role="tab"
                aria-selected={effectiveMode === 'wc'}
                onClick={() => onModeChange('wc')}
                className={`h-9 px-3 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                  effectiveMode === 'wc'
                    ? 'bg-[#1E242E] text-[#EAECEF] border border-[#F0B90B]/60'
                    : 'bg-[#0B0E11] text-[#9AA4B2] hover:text-[#EAECEF] border border-white/[0.08]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 text-[#F0B90B]" />
                <span>WalletConnect v2</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveMode === 'eip681'}
                onClick={() => onModeChange('eip681')}
                className={`h-9 px-3 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                  effectiveMode === 'eip681'
                    ? 'bg-[#1E242E] text-[#EAECEF] border border-[#F0B90B]/60'
                    : 'bg-[#0B0E11] text-[#9AA4B2] hover:text-[#EAECEF] border border-white/[0.08]'
                }`}
              >
                <QrCode className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>EIP-681 扫码转账</span>
              </button>
            </div>
          )}

          {effectiveMode === 'wc' ? (
            hasProjectId ? (
              <div className="space-y-4">
                <div className="flex flex-col items-center justify-center rounded-lg bg-[#0B0E11] border border-white/[0.08] p-5">
                  {wcQrDataUrl ? (
                    <div className="bg-white p-3 rounded-lg">
                      <img
                        src={wcQrDataUrl}
                        alt="WalletConnect 手机钱包连接二维码"
                        className="w-52 h-52 block"
                      />
                    </div>
                  ) : wcError ? (
                    <div className="py-10 text-center space-y-3">
                      <AlertTriangle className="w-7 h-7 text-[#F6465D] mx-auto" />
                      <p className="text-xs text-[#F6465D] max-w-xs leading-relaxed">{wcError}</p>
                      <button
                        type="button"
                        onClick={onRetryWc}
                        className="h-8 px-3.5 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs font-medium text-[#EAECEF] inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>重新生成二维码</span>
                      </button>
                    </div>
                  ) : (
                    <div className="py-16 text-center space-y-2.5">
                      <Loader2 className="w-7 h-7 text-[#F0B90B] animate-spin mx-auto" />
                      <p className="text-xs text-[#9AA4B2]">正在初始化 WalletConnect v2 会话...</p>
                    </div>
                  )}

                  {wcQrDataUrl && (
                    <div className="mt-4 text-center space-y-1">
                      <p className="text-xs font-medium text-[#EAECEF]">
                        {activeOrder
                          ? `使用支持 WalletConnect 的手机钱包扫码，确认发送 ${activeOrder.expectedAmountDisplay} USDC`
                          : '使用手机钱包扫码授权连接，即可绑定付款地址并直接发起支付'}
                      </p>
                      <p className="text-[11px] text-[#76808F]">
                        支持 MetaMask、OKX Wallet、Trust Wallet、Coinbase Wallet、Rainbow、imToken 等
                      </p>
                    </div>
                  )}
                </div>

                {wcUri && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-[#9AA4B2]">手机浏览器可直接点击唤起钱包：</span>
                      <button
                        type="button"
                        onClick={() => void onCopy('wc-uri', wcUri, 'WalletConnect 连接链接')}
                        className="h-7 px-2.5 rounded bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.10] text-xs text-[#EAECEF] inline-flex items-center gap-1.5"
                      >
                        {copiedKey === 'wc-uri' ? (
                          <Check className="w-3 h-3 text-[#0ECB81]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === 'wc-uri' ? '已复制 wc 链接' : '复制 wc 链接'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {walletLinks.map((w) => (
                        <a
                          key={w.id}
                          href={w.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-9 px-3 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.10] text-xs font-medium text-[#EAECEF] flex items-center justify-between gap-1.5 transition-colors"
                        >
                          <span className="truncate">{w.name}</span>
                          <ExternalLink className="w-3 h-3 text-[#76808F] shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {wcConnecting && wcQrDataUrl && (
                  <div className="flex items-center justify-between gap-3 text-xs text-[#9AA4B2] pt-1">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F0B90B]" />
                      <span>等待手机钱包扫描并确认连接...</span>
                    </span>
                    <button
                      type="button"
                      onClick={onRetryWc}
                      className="text-[#EAECEF] hover:text-[#F0B90B] underline shrink-0"
                    >
                      刷新二维码
                    </button>
                  </div>
                )}

                {wcError && wcQrDataUrl && (
                  <p role="alert" className="text-xs text-[#F6465D] leading-relaxed">
                    {wcError}
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-lg bg-[#0B0E11] border border-[#F0B90B]/30 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#F0B90B] shrink-0 mt-0.5" />
                  <div className="space-y-1.5 text-xs">
                    <p className="font-medium text-[#EAECEF]">
                      WalletConnect v2 实时会话尚未配置 Project ID
                    </p>
                    <p className="text-[#9AA4B2] leading-relaxed">
                      请在部署环境变量或 AI Studio Secrets 中设置{' '}
                      <span className="font-mono text-[#EAECEF]">WALLETCONNECT_PROJECT_ID</span>
                      （可在 Reown Cloud 免费创建），重启服务后即可开启扫码直连与自动回填交易哈希。
                    </p>
                  </div>
                </div>
                {canShowEip681 && (
                  <button
                    type="button"
                    onClick={() => onModeChange('eip681')}
                    className="h-9 px-3.5 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>改用 EIP-681 扫码转账（立即可用）</span>
                  </button>
                )}
              </div>
            )
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col items-center justify-center rounded-lg bg-[#0B0E11] border border-white/[0.08] p-5">
                {eipQrDataUrl ? (
                  <div className="bg-white p-3 rounded-lg">
                    <img
                      src={eipQrDataUrl}
                      alt="Base 主网 USDC 转账 EIP-681 二维码"
                      className="w-52 h-52 block"
                    />
                  </div>
                ) : (
                  <div className="py-16 text-xs text-[#9AA4B2]">正在生成转账二维码...</div>
                )}

                {activeOrder && (
                  <div className="mt-4 text-center space-y-1">
                    <p className="text-xs text-[#9AA4B2]">
                      精确转账金额：
                      <span className="font-mono font-semibold text-[#F0B90B] ml-1.5">
                        {activeOrder.expectedAmountDisplay} USDC
                      </span>
                    </p>
                    <p className="text-[11px] text-[#76808F] leading-relaxed">
                      使用支持 EIP-681 的手机钱包扫码即可自动带出 Base 主网 USDC 合约、收款地址与精确金额；转账完成后复制交易哈希粘贴至页面核验。
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void onCopy('eip681-modal', paymentUri, 'EIP-681 支付链接')}
                  className="h-9 px-3.5 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs font-medium text-[#EAECEF] inline-flex items-center gap-1.5"
                >
                  {copiedKey === 'eip681-modal' ? (
                    <Check className="w-3.5 h-3.5 text-[#0ECB81]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === 'eip681-modal' ? '已复制支付链接' : '复制 EIP-681 链接'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11] text-xs font-semibold"
                >
                  已转账，去粘贴 Tx Hash
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
