import { createServer } from 'http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { createLogger } from '@scheduler/shared';
import { disconnectPrisma } from '@scheduler/database';
import { wsBroadcaster } from './websocket/server.js';

const logger = createLogger({ name: 'api-server' });

async function bootstrap(): Promise<void> {
  const app = createApp();
  const server = createServer(app);

  // Initialize real-time WebSocket broadcasting server
  wsBroadcaster.init(server);

  server.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        environment: env.NODE_ENV,
        healthEndpoint: `http://localhost:${env.PORT}/api/health`,
        websocketEndpoint: `ws://localhost:${env.PORT}/ws`,
      },
      `🚀 API Server & WebSocket broadcaster is running on port ${env.PORT}`,
    );
  });

  // Graceful shutdown handling
  let isShuttingDown = false;

  const gracefulShutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info({ signal }, `Received ${signal}. Initiating graceful shutdown...`);

    // Force exit timeout in case connections hang
    const forceExitTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out after 10s. Forcing exit.');
      process.exit(1);
    }, 10000);
    forceExitTimer.unref();

    wsBroadcaster.close();

    server.close(async (err) => {
      if (err) {
        logger.error({ err }, 'Error closing HTTP server');
      } else {
        logger.info('HTTP server closed successfully');
      }

      // Disconnect database client
      await disconnectPrisma();

      logger.info('Graceful shutdown completed. Exiting process.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Unhandled Promise Rejection detected');
  });

  process.on('uncaughtException', (error) => {
    logger.fatal({ error }, 'Uncaught Exception detected. Exiting.');
    process.exit(1);
  });
}

bootstrap().catch((error) => {
  logger.fatal({ error }, 'Failed to bootstrap API server');
  process.exit(1);
});
