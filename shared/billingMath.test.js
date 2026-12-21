import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ERC20_TRANSFER_TOPIC,
  buildEip681TransferUri,
  buildMobileWalletLinks,
  computeNewExpiry,
  decodeErc20TransferLog,
  encodeErc20TransferData,
  findMatchingUsdcTransferLog,
  formatCountdownMmSs,
  formatRemainingDuration,
  formatUsdcUnits,
  getWebhookPlan,
  isValidEvmAddress,
  isValidTxHash,
  parseEvmChainId,
} from './billingMath.js';
import { BASE_NETWORK } from './constants.js';

const USDC = BASE_NETWORK.defaultUsdcContract;
const OTHER_TOKEN = '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2';
const RECIPIENT = '0x1111111111111111111111111111111111111111';
const PAYER = '0x2222222222222222222222222222222222222222';
const OTHER_PAYER = '0x3333333333333333333333333333333333333333';

function padAddr(addr) {
  return `0x${addr.slice(2).toLowerCase().padStart(64, '0')}`;
}

function padUint(val) {
  return `0x${BigInt(val).toString(16).padStart(64, '0')}`;
}

test('validates EVM addresses and tx hashes strictly', () => {
  assert.equal(isValidEvmAddress(USDC), true);
  assert.equal(isValidEvmAddress('0x1234'), false);
  assert.equal(isValidEvmAddress('833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'), false);
  assert.equal(isValidTxHash(`0x${'ab'.repeat(32)}`), true);
  assert.equal(isValidTxHash(`0x${'ab'.repeat(31)}`), false);
  assert.equal(isValidTxHash(`0x${'zz'.repeat(32)}`), false);
});

test('encodes ERC-20 USDC.transfer calldata accurately', () => {
  const data = encodeErc20TransferData(RECIPIENT, 1_004_821);
  assert.equal(data.length, 2 + 8 + 64 + 64);
  assert.equal(data.slice(0, 10), '0xa9059cbb');
  assert.equal(data.slice(10, 74), '0'.repeat(24) + '1'.repeat(40));
  assert.equal(BigInt(`0x${data.slice(74)}`), 1_004_821n);
  assert.throws(() => encodeErc20TransferData('invalid', 100));
  assert.throws(() => encodeErc20TransferData(RECIPIENT, 0));
});

test('formats USDC atomic units with exact BigInt precision and builds EIP-681 URI', () => {
  assert.equal(formatUsdcUnits(1_000_000), '1.000000');
  assert.equal(formatUsdcUnits(1_000_000, { trimTrailingZeros: true }), '1');
  assert.equal(formatUsdcUnits(1_004_821), '1.004821');
  assert.equal(formatUsdcUnits(15_009_999), '15.009999');
  assert.equal(formatUsdcUnits(500_000, { trimTrailingZeros: true }), '0.50');
  const uri = buildEip681TransferUri({
    usdcContract: USDC,
    chainId: 8453,
    recipientAddress: RECIPIENT,
    amountUnits: 5_001_234,
  });
  assert.equal(
    uri,
    `ethereum:${USDC.toLowerCase()}@8453/transfer?address=${RECIPIENT}&uint256=5001234`,
  );
});

test('decodes valid Transfer logs and rejects malformed/removed/non-transfer logs', () => {
  const validLog = {
    address: USDC,
    topics: [ERC20_TRANSFER_TOPIC, padAddr(PAYER), padAddr(RECIPIENT)],
    data: padUint(5_000_123),
    logIndex: '0x2',
    removed: false,
  };
  const decoded = decodeErc20TransferLog(validLog);
  assert.deepEqual(decoded, {
    contract: USDC.toLowerCase(),
    from: PAYER,
    to: RECIPIENT,
    value: 5_000_123n,
    logIndex: 2,
  });
  assert.equal(decodeErc20TransferLog({ ...validLog, removed: true }), null);
  assert.equal(decodeErc20TransferLog({ ...validLog, topics: [ERC20_TRANSFER_TOPIC] }), null);
  assert.equal(
    decodeErc20TransferLog({ ...validLog, topics: [ERC20_TRANSFER_TOPIC, `0x${'f'.repeat(64)}`, padAddr(RECIPIENT)] }),
    null,
  );
});

test('matches canonical USDC Transfer logs and distinguishes mismatch reasons', () => {
  const exactLog = {
    address: USDC.toLowerCase(),
    topics: [ERC20_TRANSFER_TOPIC, padAddr(PAYER), padAddr(RECIPIENT)],
    data: padUint(1_002_345),
    logIndex: '0x4',
  };

  // Exact match (even alongside unrelated logs in a batch/smart-wallet tx)
  const hit = findMatchingUsdcTransferLog({
    logs: [
      {
        address: USDC,
        topics: [ERC20_TRANSFER_TOPIC, padAddr(PAYER), padAddr(OTHER_PAYER)],
        data: padUint(9_999_999),
        logIndex: '0x1',
      },
      exactLog,
    ],
    usdcContract: USDC,
    recipientAddress: RECIPIENT,
    expectedAmountUnits: 1_002_345,
    payerAddress: PAYER,
  });
  assert.equal(hit.reason, null);
  assert.equal(hit.matched?.logIndex, 4);

  // Wrong token contract (e.g. someone sent bridged USDT instead of native USDC)
  const wrongToken = findMatchingUsdcTransferLog({
    logs: [{ ...exactLog, address: OTHER_TOKEN }],
    usdcContract: USDC,
    recipientAddress: RECIPIENT,
    expectedAmountUnits: 1_002_345,
  });
  assert.equal(wrongToken.matched, null);
  assert.equal(wrongToken.reason, 'WRONG_TOKEN');

  // Wrong amount
  const wrongAmount = findMatchingUsdcTransferLog({
    logs: [{ ...exactLog, data: padUint(1_000_000) }],
    usdcContract: USDC,
    recipientAddress: RECIPIENT,
    expectedAmountUnits: 1_002_345,
  });
  assert.equal(wrongAmount.reason, 'WRONG_AMOUNT');

  // Wrong payer when payerAddress is bound
  const wrongPayer = findMatchingUsdcTransferLog({
    logs: [{ ...exactLog, topics: [ERC20_TRANSFER_TOPIC, padAddr(OTHER_PAYER), padAddr(RECIPIENT)] }],
    usdcContract: USDC,
    recipientAddress: RECIPIENT,
    expectedAmountUnits: 1_002_345,
    payerAddress: PAYER,
  });
  assert.equal(wrongPayer.reason, 'WRONG_PAYER');

  // No transfer to recipient
  const noTransfer = findMatchingUsdcTransferLog({
    logs: [],
    usdcContract: USDC,
    recipientAddress: RECIPIENT,
    expectedAmountUnits: 1_002_345,
  });
  assert.equal(noTransfer.reason, 'NO_TRANSFER_TO_RECIPIENT');
});

test('computes stacked expiry windows, plans, and countdown formatting', () => {
  const now = 1_700_000_000_000;
  const day = getWebhookPlan('24h');
  const week = getWebhookPlan('7d');
  const month = getWebhookPlan('30d');
  assert.equal(day?.baseAmountUnits, 1_000_000);
  assert.equal(week?.baseAmountUnits, 5_000_000);
  assert.equal(month?.baseAmountUnits, 15_000_000);
  assert.equal(getWebhookPlan('unknown'), null);

  // Fresh unlock
  assert.equal(computeNewExpiry(null, day.durationMs, now), now + day.durationMs);
  // Expired unlock restarts from now
  assert.equal(computeNewExpiry(now - 5000, day.durationMs, now), now + day.durationMs);
  // Active renewal stacks on top of remaining time
  assert.equal(computeNewExpiry(now + 10_000, week.durationMs, now), now + 10_000 + week.durationMs);

  assert.equal(formatRemainingDuration(null, now), '未解锁');
  assert.equal(formatRemainingDuration(now - 1000, now), '已过期');
  assert.equal(formatRemainingDuration(now + 2 * 3600_000 + 15 * 60_000, now), '剩余 2 小时 15 分');
  assert.equal(formatCountdownMmSs(now + 125_000, now), '02:05');
  assert.equal(formatCountdownMmSs(now - 5_000, now), '00:00');
});

test('parses hex/decimal EVM chainIds and builds safe mobile WalletConnect links', () => {
  assert.equal(parseEvmChainId('0x2105'), 8453);
  assert.equal(parseEvmChainId('8453'), 8453);
  assert.equal(parseEvmChainId(8453), 8453);
  assert.equal(parseEvmChainId('invalid'), null);

  const wcUri = 'wc:1234567890abcdef@2?relay-protocol=irn&symKey=abcdef';
  const links = buildMobileWalletLinks(wcUri);
  assert.equal(links.length, 5);
  assert.ok(links.every((item) => item.href.startsWith('https://')));
  assert.ok(links[0].href.includes(encodeURIComponent(wcUri)));
  assert.deepEqual(buildMobileWalletLinks('javascript:alert(1)'), []);
});

