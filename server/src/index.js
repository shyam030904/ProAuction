const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');
const env = require('./config/env');
const auctionManager = require('./sockets/AuctionManager');
const { attachSocketHandlers } = require('./sockets/auctionHandlers');

// Prevent unhandled errors from crashing the entire auction server
process.on('uncaughtException', (err) => {
  console.error('[UncaughtException]', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[UnhandledRejection]', reason);
});

async function bootstrap() {
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: env.clientUrl.split(',').map((s) => s.trim().replace(/\/+$/, '')),
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  attachSocketHandlers(io);
  if (env.supabaseServiceRoleKey) {
    const count = await auctionManager.restoreFromDatabase().catch((err) => {
      console.warn('[AuctionManager] Failed to restore sessions on boot:', err.message);
      return 0;
    });
    if (count > 0) {
      console.log(`[AuctionManager] Restored ${count} active auction session(s)`);
    }
  }

  server.listen(env.port, () => {
    console.log(`Server running on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
