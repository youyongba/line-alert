import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  QrCode,
  ShieldAlert,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { BASE_NETWORK } from '@shared/constants.js';
import {
  buildEip681TransferUri,
  formatCountdownMmSs,
  getWebhookPlan,
  normalizeHexAddress,
  shortHex,
} from '@shared/billingMath.js';
import { PaymentDisclaimerCard } from './PaymentDisclaimerCard.jsx';
import { WalletConnectModal } from './WalletConnectModal.jsx';

function explorerAddressUrl(address) {
  const normalized = normalizeHexAddress(address);
  return normalized ? `${BASE_NETWORK.explorerUrl}/address/${normalized}` : null;
}

export function CheckoutPanel({
  isDemo,
  config,
  activeOrder,
  ctrl,
  onExitDemoToRegister,
}) {
  const selectedPlan = getWebhookPlan(ctrl.selectedPlanId);
  const usdcContract = config?.usdcContract || BASE_NETWORK.defaultUsdcContract;
  const contractUrl = explorerAddressUrl(usdcContract);

  if (isDemo) {
    return (
      <div className="rounded-lg bg-[#12161C] border border-[#F0B90B]/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <ShieldAlert className="w-5 h-5 text-[#F0B90B] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-[#EAECEF]">
              临时体验账号不支持发起 USDC 支付
            </h3>
            <p className="text-xs text-[#9AA4B2] leading-relaxed">
              当前为无密码临时会话，退出或凭证失效后将无法找回账号及已购时长。请先退出体验并注册正式邮箱账号，再发起 Base 主网 USDC.transfer 转账解锁。下方保留了示例 Webhook 列表与收件箱供只读预览。
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onExitDemoToRegister}
          className="h-9 px-4 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
        >
          退出体验并注册
        </button>
      </div>
    );
  }

  if (!config?.configured) {
    return (
      <div className="rounded-lg bg-[#12161C] border border-[#F0B90B]/30 p-5 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#F0B90B] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-[#EAECEF]">
              支付通道尚未配置收款地址
            </h3>
            <p className="text-xs text-[#9AA4B2] leading-relaxed">
              当前已选套餐：
              <span className="text-[#EAECEF] font-medium">
                {selectedPlan ? `${selectedPlan.name}（${selectedPlan.priceUsdc} USDC）` : '—'}
              </span>
              。为防止资金误转，系统未内置默认收款地址。请部署者先在服务端环境变量中配置{' '}
              <span className="font-mono text-[#EAECEF]">BASE_USDC_RECIPIENT</span>
              （可选配置专用 <span className="font-mono text-[#EAECEF]">BASE_RPC_URL</span> 与{' '}
              <span className="font-mono text-[#EAECEF]">WALLETCONNECT_PROJECT_ID</span>
              ），重启服务后即可创建订单并自动核验链上回执。
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-white/[0.06] grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <span className="text-[#76808F] block">结算网络</span>
            <span className="font-mono text-[#EAECEF] mt-0.5 block">
              {BASE_NETWORK.displayName}（Chain ID {BASE_NETWORK.chainId}）
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-[#76808F] block">官方 USDC 合约地址</span>
            <div className="flex items-center gap-2 mt-0.5 min-w-0">
              <span className="font-mono text-[#EAECEF] truncate">{usdcContract}</span>
              <button
                type="button"
                onClick={() => void ctrl.handleCopy('contract-ref', usdcContract, 'USDC 合约地址')}
                aria-label="复制 USDC 合约地址"
                className="text-[#9AA4B2] hover:text-[#EAECEF] shrink-0"
              >
                {ctrl.copiedKey === 'contract-ref' ? (
                  <Check className="w-3.5 h-3.5 text-[#0ECB81]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              {contractUrl && (
                <a
                  href={contractUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="在 BaseScan 查看 USDC 合约"
                  className="text-[#9AA4B2] hover:text-[#EAECEF] shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const wcConnected = ctrl.walletType === 'walletconnect' && Boolean(ctrl.walletAccount);
  const injectedConnected = ctrl.walletType === 'injected' && Boolean(ctrl.walletAccount);

  const modalNode = (
    <WalletConnectModal
      open={ctrl.wcModalOpen}
      mode={ctrl.wcModalMode}
      onModeChange={ctrl.handleWcModalModeChange}
      hasProjectId={Boolean(config?.walletConnectProjectId)}
      wcUri={ctrl.wcUri}
      wcConnecting={ctrl.wcConnecting}
      wcError={ctrl.wcError}
      activeOrder={activeOrder}
      paymentUri={
        activeOrder
          ? buildEip681TransferUri({
              usdcContract: activeOrder.tokenContract,
              chainId: activeOrder.chainId,
              recipientAddress: activeOrder.recipientAddress,
              amountUnits: activeOrder.expectedAmountUnits,
            })
          : ''
      }
      copiedKey={ctrl.copiedKey}
      onCopy={ctrl.handleCopy}
      onRetryWc={ctrl.retryWalletConnect}
      onClose={ctrl.handleCloseWcModal}
    />
  );

  if (!activeOrder) {
    return (
      <>
        <div className="rounded-lg bg-[#12161C] border border-white/[0.08] p-5 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-4 items-end">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="billing-payer-address" className="text-xs text-[#9AA4B2]">
                  付款钱包地址（可选，绑定后仅接受该地址转出的交易）
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  {ctrl.walletAvailable && (
                    <button
                      type="button"
                      disabled={ctrl.walletBusy}
                      onClick={() => void ctrl.handleConnectWallet()}
                      className="text-xs text-[#F0B90B] hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Wallet className="w-3 h-3" />
                      <span>
                        {ctrl.walletBusy
                          ? '连接中...'
                          : injectedConnected
                            ? `已连接 ${shortHex(ctrl.walletAccount)}`
                            : '连接浏览器钱包'}
                      </span>
                    </button>
                  )}

                  {wcConnected ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#0ECB81]">
                      <Smartphone className="w-3 h-3" />
                      <span className="font-mono">{shortHex(ctrl.walletAccount)}</span>
                      <button
                        type="button"
                        onClick={() => void ctrl.handleDisconnectWallet()}
                        className="text-[#9AA4B2] hover:text-[#EAECEF] underline ml-0.5"
                      >
                        断开
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={ctrl.walletBusy}
                      onClick={() =>
                        ctrl.handleOpenMobileModal({ autoPay: false, mode: 'wc' })
                      }
                      className="text-xs text-[#38BDF8] hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Smartphone className="w-3 h-3" />
                      <span>WalletConnect 手机钱包</span>
                    </button>
                  )}
                </div>
              </div>
              <input
                id="billing-payer-address"
                type="text"
                value={ctrl.payerAddress}
                onChange={(e) => ctrl.setPayerAddress(e.target.value)}
                placeholder="0x...（留空则支持任意 EOA / 手机钱包 / 智能钱包 / 交易所提币）"
                className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={ctrl.creating}
              onClick={() => void ctrl.handleCreateOrder()}
              className="h-10 px-5 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] disabled:opacity-50 text-[#0B0E11] text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-2 transition-colors"
            >
              {ctrl.creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {ctrl.creating
                  ? '创建订单中...'
                  : `创建支付订单（${selectedPlan?.priceUsdc ?? ''} USDC）`}
              </span>
            </button>
          </div>

          <p className="text-xs text-[#76808F] leading-relaxed">
            支持浏览器钱包、WalletConnect 手机钱包扫码直连以及 EIP-681 手机扫码转账。为精确区分每笔链上转账，订单创建后会自动附加低于 0.01 USDC 的随机 6 位小数尾数，订单有效期 30 分钟。
          </p>

          <PaymentDisclaimerCard
            accepted={ctrl.disclaimerAccepted}
            onToggleAccepted={ctrl.handleToggleDisclaimer}
          />

          {ctrl.error && (
            <p role="alert" className="text-xs text-[#F6465D] leading-relaxed">
              {ctrl.error}
            </p>
          )}
        </div>
        {modalNode}
      </>
    );
  }

  const recipientUrl = explorerAddressUrl(activeOrder.recipientAddress);
  const orderContractUrl = explorerAddressUrl(activeOrder.tokenContract);
  const paymentUri = buildEip681TransferUri({
    usdcContract: activeOrder.tokenContract,
    chainId: activeOrder.chainId,
    recipientAddress: activeOrder.recipientAddress,
    amountUnits: activeOrder.expectedAmountUnits,
  });
  const hasTxInput = ctrl.txHash.trim().length > 0;
  const countdown = formatCountdownMmSs(activeOrder.expiresAt, ctrl.now);

  return (
    <>
      <div className="rounded-lg bg-[#12161C] border border-white/[0.10] divide-y divide-white/[0.06]">
        <div className="p-5 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#9AA4B2]">
              <span>步骤 1 · 请按精确金额转账（{activeOrder.planName}）</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[#F0B90B]">
                {activeOrder.expectedAmountDisplay}
              </span>
              <span className="text-sm font-mono text-[#EAECEF]">USDC</span>
              <button
                type="button"
                onClick={() =>
                  void ctrl.handleCopy('amount', activeOrder.expectedAmountDisplay, '精确金额')
                }
                aria-label="复制精确转账金额"
                className="h-8 px-2.5 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.10] text-xs text-[#EAECEF] inline-flex items-center gap-1"
              >
                {ctrl.copiedKey === 'amount' ? (
                  <Check className="w-3.5 h-3.5 text-[#0ECB81]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{ctrl.copiedKey === 'amount' ? '已复制' : '复制金额'}</span>
              </button>
            </div>
            <p className="text-xs text-[#9AA4B2]">
              请务必一字不差转入含小数尾数的精确金额，少转或多转将无法自动匹配该订单。
            </p>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#EAECEF] bg-[#0B0E11] border border-white/[0.08] rounded-md px-3 py-1.5">
            <Clock className="w-3.5 h-3.5 text-[#F0B90B]" />
            <span>剩余 {countdown}</span>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1 min-w-0">
            <span className="text-[#76808F] block">收款地址（Base 主网）</span>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[#EAECEF] truncate">
                {activeOrder.recipientAddress}
              </span>
              <button
                type="button"
                onClick={() =>
                  void ctrl.handleCopy('recipient', activeOrder.recipientAddress, '收款地址')
                }
                aria-label="复制收款地址"
                className="text-[#9AA4B2] hover:text-[#EAECEF] shrink-0"
              >
                {ctrl.copiedKey === 'recipient' ? (
                  <Check className="w-3.5 h-3.5 text-[#0ECB81]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              {recipientUrl && (
                <a
                  href={recipientUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="在 BaseScan 查看收款地址"
                  className="text-[#9AA4B2] hover:text-[#EAECEF] shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          <div className="space-y-1 min-w-0">
            <span className="text-[#76808F] block">
              网络与代币合约（Chain ID {activeOrder.chainId}）
            </span>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[#EAECEF] truncate">
                USDC · {shortHex(activeOrder.tokenContract, 10, 8)}
              </span>
              <button
                type="button"
                onClick={() =>
                  void ctrl.handleCopy('contract', activeOrder.tokenContract, 'USDC 合约地址')
                }
                aria-label="复制 USDC 合约地址"
                className="text-[#9AA4B2] hover:text-[#EAECEF] shrink-0"
              >
                {ctrl.copiedKey === 'contract' ? (
                  <Check className="w-3.5 h-3.5 text-[#0ECB81]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              {orderContractUrl && (
                <a
                  href={orderContractUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="在 BaseScan 查看 USDC 合约"
                  className="text-[#9AA4B2] hover:text-[#EAECEF] shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          {activeOrder.payerAddress && (
            <div className="space-y-1 md:col-span-2 min-w-0">
              <span className="text-[#76808F] block">已绑定付款地址</span>
              <span className="font-mono text-[#EAECEF] truncate block">
                {activeOrder.payerAddress}
              </span>
            </div>
          )}

          <div className="md:col-span-2">
            <PaymentDisclaimerCard
              compact
              accepted={ctrl.disclaimerAccepted}
              onToggleAccepted={ctrl.handleToggleDisclaimer}
            />
          </div>

          <div className="md:col-span-2 flex flex-wrap items-center gap-2.5 pt-1">
            {ctrl.walletAvailable && (
              <button
                type="button"
                disabled={ctrl.walletBusy || ctrl.cancelling}
                onClick={() => void ctrl.handleWalletPay()}
                className={`h-9 px-4 rounded-md text-xs font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50 ${
                  hasTxInput
                    ? 'bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-[#EAECEF]'
                    : 'bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11]'
                }`}
              >
                {ctrl.walletBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wallet className="w-3.5 h-3.5" />
                )}
                <span>{ctrl.walletBusy ? '等待钱包确认...' : '浏览器钱包发起支付'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={ctrl.walletBusy || ctrl.cancelling}
              onClick={() => void ctrl.handleWalletConnectPay()}
              className={`h-9 px-4 rounded-md text-xs font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50 ${
                !ctrl.walletAvailable && !hasTxInput
                  ? 'bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11]'
                  : 'bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-[#EAECEF]'
              }`}
            >
              {ctrl.walletBusy && wcConnected ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Smartphone className="w-3.5 h-3.5 text-[#38BDF8]" />
              )}
              <span>
                {wcConnected
                  ? `手机钱包直接支付（${shortHex(ctrl.walletAccount)}）`
                  : 'WalletConnect 手机钱包支付'}
              </span>
            </button>

            <button
              type="button"
              disabled={!paymentUri || ctrl.cancelling}
              onClick={() =>
                ctrl.handleOpenMobileModal({ autoPay: false, mode: 'eip681' })
              }
              className="h-9 px-3.5 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs font-medium text-[#EAECEF] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <QrCode className="w-3.5 h-3.5 text-[#9AA4B2]" />
              <span>扫码转账二维码</span>
            </button>

            {wcConnected && (
              <button
                type="button"
                disabled={ctrl.walletBusy}
                onClick={() => void ctrl.handleDisconnectWallet()}
                className="h-9 px-3 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs text-[#9AA4B2] hover:text-[#EAECEF] transition-colors disabled:opacity-50"
              >
                断开手机钱包
              </button>
            )}

            <button
              type="button"
              disabled={ctrl.cancelling || ctrl.walletBusy}
              onClick={() => void ctrl.handleCancelOrder()}
              className="h-9 px-3.5 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs font-medium text-[#9AA4B2] hover:text-[#EAECEF] disabled:opacity-50 transition-colors"
            >
              {ctrl.cancelling ? '取消中...' : '取消订单'}
            </button>
          </div>
        </div>

        <form onSubmit={(e) => void ctrl.handleVerify(e)} className="p-5 space-y-3" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="billing-tx-hash" className="block text-xs text-[#9AA4B2]">
              步骤 2 · 粘贴交易哈希（Tx Hash）完成链上核验并解锁
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="billing-tx-hash"
                type="text"
                value={ctrl.txHash}
                onChange={(e) => ctrl.handleTxHashChange(e.target.value)}
                placeholder="0x..."
                className="flex-1 h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
              />
              <button
                type="submit"
                disabled={ctrl.verifying || !hasTxInput}
                className={`h-10 px-5 rounded-md text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
                  hasTxInput
                    ? 'bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11]'
                    : 'bg-[#181D25] border border-white/[0.12] text-[#EAECEF]'
                }`}
              >
                {(ctrl.verifying || ctrl.polling) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{ctrl.verifying ? '核验中...' : '验证并解锁'}</span>
              </button>
            </div>
          </div>

          {ctrl.statusHint && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#38BDF8]">
              <span>{ctrl.statusHint}</span>
              {ctrl.polling && (
                <button
                  type="button"
                  onClick={ctrl.stopPolling}
                  className="text-[#9AA4B2] hover:text-[#EAECEF] underline"
                >
                  停止自动重试
                </button>
              )}
            </div>
          )}

          {ctrl.error && (
            <p role="alert" className="text-xs text-[#F6465D] leading-relaxed">
              {ctrl.error}
            </p>
          )}
        </form>
      </div>
      {modalNode}
    </>
  );
}
