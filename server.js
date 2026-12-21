import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createAuthRouter } from './server/auth.js';
import { createBillingRouter } from './server/billing.js';
import { config } from './server/config.js';
import { cleanupExpiredAuthRecords, closeDb, getDb } from './server/db.js';
import { seedDemoWorkspace } from './server/demoSeed.js';
import { alertEngine } from './server/engine.js';
import { marketService } from './server/market.js';
import { createApiRouter } from './server/routes.js';
import { webhookService } from './server/webhook.js';
import { ClientWsHub } from './server/wsHub.js';

async function bootstrap() {
  // Initialize SQLite store & clean expired auth tokens
  getDb();
  cleanupExpiredAuthRecords();
  const cleanupTimer = setInterval(cleanupExpiredAuthRecords, 15 * 60_000);

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ts: Date.now() });
  });

  app.use(
    '/api/auth',
    createAuthRouter({
      seedDemoWorkspace,
      onUserAlertsChanged: () => alertEngine.syncSubscriptions(),
    }),
  );
  app.use(
    '/api/billing',
    createBillingRouter({
      onAccessRevoked: (userId) => webhookService.cancelForUser(userId),
    }),
  );
  app.use('/api', createApiRouter());

  // 404 for unknown API paths so they never fall through to HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: '接口不存在' });
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    const isApi = req.path.startsWith('/api');
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ error: '请求体 JSON 格式无效' });
      return;
    }
    console.error('[server] unhandled express error:', err);
    if (isApi) {
      res.status(status).json({ error: status >= 500 ? '服务器内部错误，请稍后重试' : err?.message || '请求失败' });
      return;
    }
    res.status(status).type('text/plain').send('服务暂时不可用');
  });

  const server = http.createServer(app);
  const wsHub = new ClientWsHub(server);

  // Start background alert evaluation engine (independent of online users)
  alertEngine.start();

  if (config.isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(config.port, '0.0.0.0', () => {
    console.log(`[server] Binance K-Line Alert System listening on http://0.0.0.0:${config.port}`);
  });

  const shutdown = () => {
    clearInterval(cleanupTimer);
    alertEngine.stop();
    webhookService.cancelAll();
    wsHub.close();
    marketService.destroy();
    closeDb();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandledRejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] uncaughtException:', err);
});

bootstrap().catch((err) => {
  console.error('[server] fatal startup error:', err);
  process.exit(1);
});
