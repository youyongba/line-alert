/**
 * Shared domain constants and display labels used by both server and client.
 */

export const SUPPORTED_INTERVALS = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '6h',
  '8h',
  '12h',
  '1d',
  '3d',
  '1w',
];

export const QUICK_INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'];

export const INTERVAL_LABELS = {
  '1m': '1分',
  '3m': '3分',
  '5m': '5分',
  '15m': '15分',
  '30m': '30分',
  '1h': '1小时',
  '2h': '2小时',
  '4h': '4小时',
  '6h': '6小时',
  '8h': '8小时',
  '12h': '12小时',
  '1d': '1天',
  '3d': '3天',
  '1w': '1周',
};

export const BINANCE_LIMITS = {
  MAX_STREAMS_PER_CONNECTION: 1024,
  MAX_INBOUND_MSG_PER_SEC: 5,
  MAX_CONNECT_ATTEMPTS_PER_5MIN: 300,
  CONNECTION_LIFETIME_MS: 24 * 60 * 60 * 1000,
  PROACTIVE_ROTATE_MS: 23 * 60 * 60 * 1000 + 55 * 60 * 1000,
  RECONNECT_BACKOFF_MS: [1000, 2000, 5000, 15000, 30000],
};

export const WEBHOOK_RETRY_DELAYS_MS = [1000, 5000, 30000];

export const DISABLED_REASON_DRAWING_DELETED = '关联画线已删除';
export const FUTURE_EXTRAPOLATION_NOTICE = '触发水平由未来锚点外推';

export const OPERATOR_LABELS = {
  cross_up: '上穿',
  cross_down: '下穿',
  touch: '触及',
  macd_golden_cross: '金叉 (DIF↑DEA)',
  macd_death_cross: '死叉 (DIF↓DEA)',
  macd_zero_up: 'DIF 上穿 0 轴',
  macd_zero_down: 'DIF 下穿 0 轴',
  rsi_cross_up: '上穿阈值',
  rsi_cross_down: '下穿阈值',
};

export const ALERT_SOURCE_LABELS = {
  drawing: '画线',
  macd: 'MACD',
  rsi: 'RSI',
};

export const DRAWING_TYPE_LABELS = {
  horizontal: '水平线',
  trendline: '趋势线',
};

export const ALERT_STATUS_LABELS = {
  enabled: '运行中',
  disabled: '已禁用',
  expired: '已过期',
};

export const DELIVERY_STATUS_LABELS = {
  pending: '待发送',
  retrying: '重试中',
  success: '发送成功',
  failed: '发送失败',
  suppressed: '已抑制',
};

export const DEFAULT_SYMBOLS = [
  { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', pricePrecision: 2 },
  { symbol: 'ETHUSDT', baseAsset: 'ETH', quoteAsset: 'USDT', pricePrecision: 2 },
  { symbol: 'BNBUSDT', baseAsset: 'BNB', quoteAsset: 'USDT', pricePrecision: 2 },
  { symbol: 'SOLUSDT', baseAsset: 'SOL', quoteAsset: 'USDT', pricePrecision: 2 },
  { symbol: 'XRPUSDT', baseAsset: 'XRP', quoteAsset: 'USDT', pricePrecision: 4 },
  { symbol: 'DOGEUSDT', baseAsset: 'DOGE', quoteAsset: 'USDT', pricePrecision: 5 },
  { symbol: 'ADAUSDT', baseAsset: 'ADA', quoteAsset: 'USDT', pricePrecision: 4 },
  { symbol: 'AVAXUSDT', baseAsset: 'AVAX', quoteAsset: 'USDT', pricePrecision: 2 },
  { symbol: 'LINKUSDT', baseAsset: 'LINK', quoteAsset: 'USDT', pricePrecision: 3 },
  { symbol: 'DOTUSDT', baseAsset: 'DOT', quoteAsset: 'USDT', pricePrecision: 3 },
  { symbol: 'SUIUSDT', baseAsset: 'SUI', quoteAsset: 'USDT', pricePrecision: 4 },
  { symbol: 'LTCUSDT', baseAsset: 'LTC', quoteAsset: 'USDT', pricePrecision: 2 },
  { symbol: 'ARBUSDT', baseAsset: 'ARB', quoteAsset: 'USDT', pricePrecision: 4 },
  { symbol: 'OPUSDT', baseAsset: 'OP', quoteAsset: 'USDT', pricePrecision: 3 },
  { symbol: 'TONUSDT', baseAsset: 'TON', quoteAsset: 'USDT', pricePrecision: 3 },
  { symbol: 'AAVEUSDT', baseAsset: 'AAVE', quoteAsset: 'USDT', pricePrecision: 2 },
];

export const DEFAULT_SYSTEM_CONFIG = {
  sessionPolicy: 'multi',
  maxActiveSessions: 3,
  accessTokenTtlSec: 1200,
  minCooldownSec: 5,
};

export const DEFAULT_MARKET_STATUS = {
  state: 'connecting',
  shardCount: 0,
  subscribedStreams: 0,
  lastEventAt: null,
  reconnectAttempts: 0,
};

export const BASE_NETWORK = {
  chainId: 8453,
  chainIdHex: '0x2105',
  name: 'Base',
  displayName: 'Base 主网',
  tokenSymbol: 'USDC',
  tokenDecimals: 6,
  defaultUsdcContract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  defaultRpcUrl: 'https://mainnet.base.org',
  explorerUrl: 'https://basescan.org',
  nativeCurrency: {
    name: 'Ether',
    symbol: 'ETH',
    decimals: 18,
  },
};

export const PAYMENT_ORDER_TTL_MS = 30 * 60 * 1000;
export const PAYMENT_MICRO_SUFFIX_MAX = 9999;

export const WEBHOOK_PLANS = [
  {
    id: '24h',
    name: '24 小时',
    durationLabel: '24 小时',
    durationMs: 24 * 60 * 60 * 1000,
    priceUsdc: '1',
    baseAmountUnits: 1_000_000,
    dailyHint: '1.00 USDC / 天',
    description: '适合短线盯盘、临时事件跟踪与快速验证',
    savingsLabel: null,
    recommended: false,
  },
  {
    id: '7d',
    name: '1 周',
    durationLabel: '7 天',
    durationMs: 7 * 24 * 60 * 60 * 1000,
    priceUsdc: '5',
    baseAmountUnits: 5_000_000,
    dailyHint: '约 0.71 USDC / 天',
    description: '适合持续波段交易与日常机器人推送',
    savingsLabel: '省 29%',
    recommended: true,
  },
  {
    id: '30d',
    name: '1 个月',
    durationLabel: '30 天',
    durationMs: 30 * 24 * 60 * 60 * 1000,
    priceUsdc: '15',
    baseAmountUnits: 15_000_000,
    dailyHint: '0.50 USDC / 天',
    description: '适合全天候策略自动化与长期监控（30 天）',
    savingsLabel: '省 50%',
    recommended: false,
  },
];

export const PAYMENT_STATUS_LABELS = {
  pending: '待支付',
  confirmed: '已确认',
  expired: '已过期',
  cancelled: '已取消',
};

export const DEFAULT_WEBHOOK_ACCESS = {
  active: false,
  expiresAt: null,
  remainingMs: 0,
};

export const SUPPRESS_REASON_ACCESS_EXPIRED = 'Webhook 授权已过期，未发送推送（续费后自动恢复）';
