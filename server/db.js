import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";
let dbInstance = null;
function getDb() {
  if (dbInstance) return dbInstance;
  const dir = path.dirname(config.dbPath);
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(config.dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      refresh_token_hash TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      last_used_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, revoked_at, expires_at);

    CREATE TABLE IF NOT EXISTS token_blacklist (
      jti TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_blacklist_exp ON token_blacklist(expires_at);

    CREATE TABLE IF NOT EXISTS drawings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      interval TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('horizontal', 'trendline')),
      name TEXT NOT NULL,
      t1 REAL NOT NULL,
      p1 REAL NOT NULL,
      t2 REAL NOT NULL,
      p2 REAL NOT NULL,
      color TEXT NOT NULL DEFAULT '#3B82F6',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_drawings_user_sym ON drawings(user_id, symbol);

    CREATE TABLE IF NOT EXISTS webhooks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      url_enc TEXT NOT NULL,
      url_masked TEXT NOT NULL,
      secret_enc TEXT NOT NULL,
      is_sandbox INTEGER NOT NULL DEFAULT 0,
      sandbox_fail_mode INTEGER NOT NULL DEFAULT 0,
      verified INTEGER NOT NULL DEFAULT 0,
      verified_at INTEGER,
      last_error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_webhooks_user ON webhooks(user_id);

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL DEFAULT 'drawing' CHECK(source_type IN ('drawing', 'macd', 'rsi')),
      drawing_id TEXT REFERENCES drawings(id) ON DELETE SET NULL,
      drawing_name_snapshot TEXT,
      drawing_type_snapshot TEXT CHECK(drawing_type_snapshot IS NULL OR drawing_type_snapshot IN ('horizontal', 'trendline')),
      indicator_params_json TEXT,
      webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      interval TEXT NOT NULL,
      operator TEXT NOT NULL CHECK(operator IN ('cross_up', 'cross_down', 'touch', 'macd_golden_cross', 'macd_death_cross', 'macd_zero_up', 'macd_zero_down', 'rsi_cross_up', 'rsi_cross_down')),
      bar_close_confirm INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('enabled', 'disabled', 'expired')),
      disabled_reason TEXT,
      cooldown_sec INTEGER NOT NULL DEFAULT 60,
      valid_from INTEGER,
      valid_until INTEGER,
      note TEXT NOT NULL DEFAULT '',
      custom_json TEXT NOT NULL DEFAULT '{}',
      last_eval_price REAL,
      last_eval_time INTEGER,
      last_bar_open_time INTEGER,
      last_bar_close_price REAL,
      last_bar_close_time INTEGER,
      last_closed_bar_open_time INTEGER,
      last_triggered_at INTEGER,
      last_sent_at INTEGER,
      failure_count INTEGER NOT NULL DEFAULT 0,
      last_failure_reason TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_alerts_user ON alerts(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_alerts_stream ON alerts(symbol, interval, status);
    CREATE INDEX IF NOT EXISTS idx_alerts_drawing ON alerts(drawing_id);

    CREATE TABLE IF NOT EXISTS trigger_history (
      id TEXT PRIMARY KEY,
      alert_id TEXT NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL DEFAULT 'drawing',
      alert_name_snapshot TEXT NOT NULL,
      symbol TEXT NOT NULL,
      interval TEXT NOT NULL,
      triggered_at INTEGER NOT NULL,
      bar_open_time INTEGER NOT NULL,
      bar_close_time INTEGER NOT NULL,
      trigger_price REAL NOT NULL,
      trigger_level REAL NOT NULL,
      operator TEXT NOT NULL,
      bar_close_confirmed INTEGER NOT NULL DEFAULT 0,
      suppressed INTEGER NOT NULL DEFAULT 0,
      suppress_reason TEXT,
      delivery_status TEXT NOT NULL CHECK(delivery_status IN ('pending', 'retrying', 'success', 'failed', 'suppressed')),
      http_status INTEGER,
      retry_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      payload_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_history_user_time ON trigger_history(user_id, triggered_at DESC);
    CREATE INDEX IF NOT EXISTS idx_history_alert_time ON trigger_history(alert_id, triggered_at DESC);

    CREATE TABLE IF NOT EXISTS sandbox_deliveries (
      id TEXT PRIMARY KEY,
      webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      method TEXT NOT NULL CHECK(method IN ('GET', 'POST')),
      query_json TEXT NOT NULL,
      headers_json TEXT NOT NULL,
      body_json TEXT,
      signature_valid INTEGER NOT NULL DEFAULT 0,
      response_status INTEGER NOT NULL,
      response_body_json TEXT,
      received_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sandbox_webhook ON sandbox_deliveries(webhook_id, received_at DESC);

    CREATE TABLE IF NOT EXISTS payment_orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL CHECK(plan_id IN ('24h', '7d', '30d')),
      chain_id INTEGER NOT NULL,
      token_contract TEXT NOT NULL,
      token_symbol TEXT NOT NULL DEFAULT 'USDC',
      recipient_address TEXT NOT NULL,
      payer_address TEXT,
      base_amount_units INTEGER NOT NULL,
      expected_amount_units INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'confirmed', 'expired', 'cancelled')),
      tx_hash TEXT UNIQUE,
      log_index INTEGER,
      confirmed_from TEXT,
      block_number INTEGER,
      block_timestamp INTEGER,
      granted_from INTEGER,
      granted_until INTEGER,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      confirmed_at INTEGER,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_payment_orders_amt ON payment_orders(expected_amount_units, created_at DESC);

    CREATE TABLE IF NOT EXISTS consumed_tx_hashes (
      tx_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL,
      consumed_at INTEGER NOT NULL
    );
  `);
  const alertCols = db.prepare("PRAGMA table_info(alerts)").all();
  const alertSchemaRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'alerts'").get();
  const needsAlertMigration = !alertCols.some((c) => c.name === "source_type") || !String(alertSchemaRow?.sql || "").includes("macd_golden_cross");
  if (needsAlertMigration) {
    db.exec("PRAGMA foreign_keys = OFF;");
    try {
      db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE alerts_v2 (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source_type TEXT NOT NULL DEFAULT 'drawing' CHECK(source_type IN ('drawing', 'macd', 'rsi')),
          drawing_id TEXT REFERENCES drawings(id) ON DELETE SET NULL,
          drawing_name_snapshot TEXT,
          drawing_type_snapshot TEXT CHECK(drawing_type_snapshot IS NULL OR drawing_type_snapshot IN ('horizontal', 'trendline')),
          indicator_params_json TEXT,
          webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE RESTRICT,
          name TEXT NOT NULL,
          symbol TEXT NOT NULL,
          interval TEXT NOT NULL,
          operator TEXT NOT NULL CHECK(operator IN ('cross_up', 'cross_down', 'touch', 'macd_golden_cross', 'macd_death_cross', 'macd_zero_up', 'macd_zero_down', 'rsi_cross_up', 'rsi_cross_down')),
          bar_close_confirm INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL CHECK(status IN ('enabled', 'disabled', 'expired')),
          disabled_reason TEXT,
          cooldown_sec INTEGER NOT NULL DEFAULT 60,
          valid_from INTEGER,
          valid_until INTEGER,
          note TEXT NOT NULL DEFAULT '',
          custom_json TEXT NOT NULL DEFAULT '{}',
          last_eval_price REAL,
          last_eval_time INTEGER,
          last_bar_open_time INTEGER,
          last_bar_close_price REAL,
          last_bar_close_time INTEGER,
          last_closed_bar_open_time INTEGER,
          last_triggered_at INTEGER,
          last_sent_at INTEGER,
          failure_count INTEGER NOT NULL DEFAULT 0,
          last_failure_reason TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO alerts_v2 (
          id, user_id, source_type, drawing_id, drawing_name_snapshot, drawing_type_snapshot,
          indicator_params_json, webhook_id, name, symbol, interval, operator, bar_close_confirm,
          status, disabled_reason, cooldown_sec, valid_from, valid_until, note, custom_json,
          last_eval_price, last_eval_time, last_bar_open_time, last_bar_close_price,
          last_bar_close_time, last_closed_bar_open_time, last_triggered_at, last_sent_at,
          failure_count, last_failure_reason, created_at, updated_at
        )
        SELECT
          id, user_id, 'drawing', drawing_id, drawing_name_snapshot, drawing_type_snapshot,
          NULL, webhook_id, name, symbol, interval, operator, bar_close_confirm,
          status, disabled_reason, cooldown_sec, valid_from, valid_until, note, custom_json,
          last_eval_price, last_eval_time, last_bar_open_time, last_bar_close_price,
          last_bar_close_time, last_closed_bar_open_time, last_triggered_at, last_sent_at,
          failure_count, last_failure_reason, created_at, updated_at
        FROM alerts;
        DROP TABLE alerts;
        ALTER TABLE alerts_v2 RENAME TO alerts;
        CREATE INDEX IF NOT EXISTS idx_alerts_user ON alerts(user_id, status);
        CREATE INDEX IF NOT EXISTS idx_alerts_stream ON alerts(symbol, interval, status);
        CREATE INDEX IF NOT EXISTS idx_alerts_drawing ON alerts(drawing_id);
        COMMIT;
      `);
    } catch (err) {
      try { db.exec("ROLLBACK;"); } catch {}
      throw err;
    } finally {
      db.exec("PRAGMA foreign_keys = ON;");
    }
  }
  const histCols = db.prepare("PRAGMA table_info(trigger_history)").all();
  if (!histCols.some((c) => c.name === "source_type")) {
    db.exec("ALTER TABLE trigger_history ADD COLUMN source_type TEXT NOT NULL DEFAULT 'drawing'");
  }
  const userCols = db.prepare("PRAGMA table_info(users)").all();
  if (!userCols.some((c) => c.name === "webhook_access_until")) {
    db.exec("ALTER TABLE users ADD COLUMN webhook_access_until INTEGER");
  }
  db.exec(`
    INSERT OR IGNORE INTO consumed_tx_hashes (tx_hash, user_id, order_id, consumed_at)
    SELECT tx_hash, user_id, id, COALESCE(confirmed_at, updated_at)
    FROM payment_orders
    WHERE tx_hash IS NOT NULL;
  `);
  dbInstance = db;
  return db;
}
function runInTransaction(fn) {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
function cleanupExpiredAuthRecords() {
  const db = getDb();
  const nowSec = Math.floor(Date.now() / 1e3);
  const nowMs = Date.now();
  db.prepare("DELETE FROM token_blacklist WHERE expires_at <= ?").run(nowSec);
  db.prepare("DELETE FROM sessions WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at < ?)").run(
    nowMs,
    nowMs - 30 * 24 * 3600 * 1e3
  );
}
function closeDb() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
    }
    dbInstance = null;
  }
}
export {
  cleanupExpiredAuthRecords,
  closeDb,
  getDb,
  runInTransaction
};
