import QRCode from 'qrcode';
import { BASE_NETWORK } from '@shared/constants.js';
import {
  encodeErc20TransferData,
  normalizeHexAddress,
  parseEvmChainId,
} from '@shared/billingMath.js';

let wcProviderInstance = null;

function getInjectedProvider() {
  if (typeof window === 'undefined') return null;
  return window.ethereum && typeof window.ethereum.request === 'function' ? window.ethereum : null;
}

export function hasInjectedWallet() {
  return Boolean(getInjectedProvider());
}

export function getWalletConnectSession() {
  if (!wcProviderInstance || !wcProviderInstance.session) return null;
  const account = normalizeHexAddress(wcProviderInstance.accounts?.[0]);
  if (!account) return null;
  return {
    account,
    chainId: wcProviderInstance.chainId ?? BASE_NETWORK.chainId,
    walletType: 'walletconnect',
  };
}

export async function disconnectWalletConnect() {
  const provider = wcProviderInstance;
  wcProviderInstance = null;
  if (!provider) return;
  try {
    await provider.disconnect();
  } catch {
    // Ignore errors when session already expired on mobile wallet side
  }
}

export async function connectWallet() {
  const provider = getInjectedProvider();
  if (!provider) {
    throw new Error('未检测到浏览器 Web3 钱包插件，您可使用 WalletConnect 手机钱包或手动转账');
  }
  const accounts = await provider.request({ method: 'eth_requestAccounts' });
  const rawAccount = Array.isArray(accounts) ? accounts[0] : null;
  const account = normalizeHexAddress(rawAccount);
  if (!account) {
    throw new Error('未能获取有效的钱包地址');
  }
  const chainId = await provider.request({ method: 'eth_chainId' });
  return {
    account,
    chainId: parseEvmChainId(chainId),
    walletType: 'injected',
  };
}

export async function connectWalletConnect({
  projectId,
  onDisplayUri,
  onDisconnect,
  signal,
} = {}) {
  if (!projectId) {
    throw new Error(
      '尚未配置 WALLETCONNECT_PROJECT_ID，暂无法发起 WalletConnect v2 实时会话；您可改用 EIP-681 扫码转账或手动粘贴交易哈希。',
    );
  }
  if (typeof window === 'undefined') {
    throw new Error('请在浏览器环境中连接钱包');
  }

  const existing = getWalletConnectSession();
  if (existing) {
    return existing;
  }

  const { EthereumProvider } = await import('@walletconnect/ethereum-provider');
  if (signal?.aborted) {
    throw new Error('已取消 WalletConnect 连接');
  }

  const provider = await EthereumProvider.init({
    projectId,
    chains: [BASE_NETWORK.chainId],
    optionalChains: [BASE_NETWORK.chainId],
    rpcMap: {
      [BASE_NETWORK.chainId]: BASE_NETWORK.defaultRpcUrl,
    },
    showQrModal: false,
    methods: ['eth_sendTransaction', 'wallet_switchEthereumChain', 'wallet_addEthereumChain'],
    events: ['chainChanged', 'accountsChanged', 'disconnect'],
    metadata: {
      name: '线警',
      description: '币安 K 线画线警报与 Base 主网 USDC 支付',
      url: window.location.origin,
      icons: [],
    },
  });

  const handleDisplayUri = (uri) => {
    if (!signal?.aborted && typeof uri === 'string' && uri.startsWith('wc:')) {
      onDisplayUri?.(uri);
    }
  };

  const handleDisconnect = () => {
    if (wcProviderInstance === provider) {
      wcProviderInstance = null;
    }
    onDisconnect?.();
  };

  provider.on('display_uri', handleDisplayUri);
  provider.on('disconnect', handleDisconnect);

  try {
    if (signal?.aborted) {
      throw new Error('已取消 WalletConnect 连接');
    }

    if (!provider.session) {
      const abortPromise = signal
        ? new Promise((_, reject) => {
            if (signal.aborted) {
              reject(new Error('已取消 WalletConnect 连接'));
              return;
            }
            signal.addEventListener(
              'abort',
              () => reject(new Error('已取消 WalletConnect 连接')),
              { once: true },
            );
          })
        : null;

      if (abortPromise) {
        await Promise.race([provider.connect(), abortPromise]);
      } else {
        await provider.connect();
      }
    }

    const account = normalizeHexAddress(provider.accounts?.[0]);
    if (!account) {
      throw new Error('手机钱包未返回有效的收款/付款地址');
    }
    wcProviderInstance = provider;
    return {
      account,
      chainId: parseEvmChainId(provider.chainId) ?? BASE_NETWORK.chainId,
      walletType: 'walletconnect',
    };
  } catch (err) {
    provider.removeListener?.('display_uri', handleDisplayUri);
    if (wcProviderInstance !== provider) {
      try {
        await provider.disconnect();
      } catch {
      }
    }
    throw err;
  } finally {
    provider.removeListener?.('display_uri', handleDisplayUri);
  }
}

export async function ensureBaseNetwork(provider) {
  if (!provider) {
    throw new Error('未检测到可用钱包连接');
  }
  const current = await provider.request({ method: 'eth_chainId' });
  if (parseEvmChainId(current) === BASE_NETWORK.chainId) {
    return;
  }
  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: BASE_NETWORK.chainIdHex }],
    });
  } catch (err) {
    const code = err && typeof err === 'object' ? err.code : null;
    if (code === 4902) {
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: BASE_NETWORK.chainIdHex,
            chainName: BASE_NETWORK.name,
            rpcUrls: [BASE_NETWORK.defaultRpcUrl],
            blockExplorerUrls: [BASE_NETWORK.explorerUrl],
            nativeCurrency: BASE_NETWORK.nativeCurrency,
          },
        ],
      });
      return;
    }
    throw err;
  }
}

export async function sendUsdcTransfer({
  walletType = 'injected',
  from,
  usdcContract,
  recipientAddress,
  amountUnits,
}) {
  const isWc = walletType === 'walletconnect';
  const provider = isWc ? wcProviderInstance : getInjectedProvider();
  if (!provider) {
    throw new Error(
      isWc
        ? 'WalletConnect 会话已断开，请重新扫码连接手机钱包'
        : '未检测到浏览器 Web3 钱包插件',
    );
  }

  let sender = normalizeHexAddress(from);
  if (!sender) {
    if (isWc) {
      sender = normalizeHexAddress(provider.accounts?.[0]);
      if (!sender) {
        throw new Error('WalletConnect 会话未返回钱包地址，请重新连接');
      }
    } else {
      const connected = await connectWallet();
      sender = connected.account;
    }
  }

  const contract = normalizeHexAddress(usdcContract);
  const recipient = normalizeHexAddress(recipientAddress);
  if (!contract || !recipient) {
    throw new Error('代币合约或收款地址无效');
  }

  await ensureBaseNetwork(provider);
  const data = encodeErc20TransferData(recipient, amountUnits);
  const txHash = await provider.request({
    method: 'eth_sendTransaction',
    params: [
      {
        from: sender,
        to: contract,
        data,
        value: '0x0',
      },
    ],
  });
  if (typeof txHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
    throw new Error('钱包未返回有效的交易哈希，请在钱包记录中复制哈希后手动验证');
  }
  return { txHash, from: sender };
}

export async function generateQrDataUrl(text) {
  if (!text) return null;
  return QRCode.toDataURL(text, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0B0E11',
      light: '#FFFFFF',
    },
  });
}

export async function copyText(text) {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to textarea copy fallback
    }
  }
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(area);
  }
}

export function getWalletErrorMessage(err) {
  const code = err && typeof err === 'object' ? err.code : null;
  const rawMessage = err instanceof Error && err.message ? err.message : '';
  if (code === 4001 || /user rejected|rejected the request|cancelled/i.test(rawMessage)) {
    return '您已取消钱包操作';
  }
  if (code === -32002) {
    return '钱包已有待处理的请求，请打开钱包确认';
  }
  if (code === -32603) {
    return '钱包发送交易失败，请检查 Base 主网 USDC 与 ETH Gas 余额';
  }
  if (/proposal expired/i.test(rawMessage)) {
    return 'WalletConnect 二维码已过期，请重新生成后再扫码';
  }
  if (/disconnected|session currently disconnected/i.test(rawMessage)) {
    return '手机钱包连接已断开，请重新扫码连接';
  }
  if (rawMessage) return rawMessage;
  return '钱包调用失败，请重试或改用手动转账';
}
