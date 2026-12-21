import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyOnChainTransfer } from './billing.js';
import { ERC20_TRANSFER_TOPIC } from '../shared/billingMath.js';
import { BASE_NETWORK } from '../shared/constants.js';

const USDC = BASE_NETWORK.defaultUsdcContract;
const RECIPIENT = '0x1111111111111111111111111111111111111111';
const PAYER = '0x2222222222222222222222222222222222222222';
const TX_HASH = `0x${'ab'.repeat(32)}`;
const BASE_TIME = 1_760_000_000_000;

function padAddr(addr) {
  return `0x${addr.slice(2).toLowerCase().padStart(64, '0')}`;
}
function padUint(val) {
  return `0x${BigInt(val).toString(16).padStart(64, '0')}`;
}

function makeOrder(overrides = {}) {
  return {
    id: 'ord_test',
    tokenContract: USDC,
    recipientAddress: RECIPIENT,
    payerAddress: PAYER,
    expectedAmountUnits: 1_004_321,
    createdAt: BASE_TIME,
    expiresAt: BASE_TIME + 30 * 60_000,
    ...overrides,
  };
}

function makeRpc(overrides = {}) {
  const defaults = {
    eth_chainId: '0x2105',
    eth_blockNumber: '0x100',
    eth_getTransactionReceipt: {
      status: '0x1',
      blockNumber: '0xff',
      to: '0x0000000071727De22E5E9d8BAf0edAc6f37da032', // smart-wallet wrapper still valid when USDC emits Transfer
      logs: [
        {
          address: USDC,
          topics: [ERC20_TRANSFER_TOPIC, padAddr(PAYER), padAddr(RECIPIENT)],
          data: padUint(1_004_321),
          logIndex: '0x3',
        },
      ],
    },
    eth_getBlockByNumber: {
      timestamp: `0x${Math.floor((BASE_TIME + 15_000) / 1000).toString(16)}`,
    },
  };
  const table = { ...defaults, ...overrides };
  return async (method) => table[method];
}

test('verifyOnChainTransfer accepts valid Base mainnet USDC Transfer log (including smart wallet tx)', async () => {
  const res = await verifyOnChainTransfer({
    order: makeOrder(),
    txHash: TX_HASH,
    requiredConfirmations: 2,
    rpcCall: makeRpc(),
    skipChainCache: true,
  });
  assert.equal(res.ok, true);
  assert.equal(res.txHash, TX_HASH);
  assert.equal(res.logIndex, 3);
  assert.equal(res.confirmedFrom, PAYER);
  assert.equal(res.blockNumber, 255);
});

test('verifyOnChainTransfer rejects wrong chainId (e.g. Base Sepolia)', async () => {
  const res = await verifyOnChainTransfer({
    order: makeOrder(),
    txHash: TX_HASH,
    rpcCall: makeRpc({ eth_chainId: '0x14a34' }),
    skipChainCache: true,
  });
  assert.equal(res.ok, false);
  assert.equal(res.retryable, false);
  assert.match(res.error, /8453/);
});

test('verifyOnChainTransfer marks missing receipt and low confirmations as retryable', async () => {
  const missing = await verifyOnChainTransfer({
    order: makeOrder(),
    txHash: TX_HASH,
    rpcCall: makeRpc({ eth_getTransactionReceipt: null }),
    skipChainCache: true,
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.retryable, true);

  const lowConf = await verifyOnChainTransfer({
    order: makeOrder(),
    txHash: TX_HASH,
    requiredConfirmations: 5,
    rpcCall: makeRpc({ eth_blockNumber: '0x100' }),
    skipChainCache: true,
  });
  assert.equal(lowConf.ok, false);
  assert.equal(lowConf.retryable, true);
  assert.equal(lowConf.confirmations, 2);
});

test('verifyOnChainTransfer rejects reverted tx, old historical tx replay, and wrong token/amount', async () => {
  const reverted = await verifyOnChainTransfer({
    order: makeOrder(),
    txHash: TX_HASH,
    rpcCall: makeRpc({
      eth_getTransactionReceipt: { status: '0x0', blockNumber: '0xff', logs: [] },
    }),
    skipChainCache: true,
  });
  assert.equal(reverted.ok, false);
  assert.equal(reverted.retryable, false);

  const oldTx = await verifyOnChainTransfer({
    order: makeOrder(),
    txHash: TX_HASH,
    rpcCall: makeRpc({
      eth_getBlockByNumber: {
        timestamp: `0x${Math.floor((BASE_TIME - 600_000) / 1000).toString(16)}`,
      },
    }),
    skipChainCache: true,
  });
  assert.equal(oldTx.ok, false);
  assert.match(oldTx.error, /订单创建之前/);

  const wrongAmount = await verifyOnChainTransfer({
    order: makeOrder(),
    txHash: TX_HASH,
    rpcCall: makeRpc({
      eth_getTransactionReceipt: {
        status: '0x1',
        blockNumber: '0xff',
        logs: [
          {
            address: USDC,
            topics: [ERC20_TRANSFER_TOPIC, padAddr(PAYER), padAddr(RECIPIENT)],
            data: padUint(1_000_000),
            logIndex: '0x0',
          },
        ],
      },
    }),
    skipChainCache: true,
  });
  assert.equal(wrongAmount.ok, false);
  assert.match(wrongAmount.error, /1\.004321/);
});
