import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { createLogger } from '@scheduler/shared';

const logger = createLogger({ name: 'websocket-server' });

export interface WebSocketMessage {
  type: 'JOB_STATUS_CHANGED' | 'WORKER_HEARTBEAT' | 'QUEUE_METRICS_UPDATED';
  payload: Record<string, unknown>;
  timestamp: string;
}

export class WebSocketBroadcaster {
  private static instance: WebSocketBroadcaster;
  private wss: WebSocketServer | null = null;

  public static getInstance(): WebSocketBroadcaster {
    if (!WebSocketBroadcaster.instance) {
      WebSocketBroadcaster.instance = new WebSocketBroadcaster();
    }
    return WebSocketBroadcaster.instance;
  }

  public init(server: HttpServer): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws: WebSocket, req) => {
      logger.info({ ip: req.socket.remoteAddress }, 'Client connected to real-time WebSocket feed');

      // Send initial handshake
      ws.send(
        JSON.stringify({
          type: 'CONNECTED',
          message: 'Connected to Antigravity real-time telemetry stream',
          timestamp: new Date().toISOString(),
        }),
      );

      ws.on('message', (data) => {
        try {
          const parsed = JSON.parse(data.toString());
          if (parsed.type === 'PING') {
            ws.send(JSON.stringify({ type: 'PONG', timestamp: new Date().toISOString() }));
          }
        } catch {
          // Ignore invalid frames
        }
      });

      ws.on('close', () => {
        logger.debug('WebSocket client disconnected');
      });

      ws.on('error', (err) => {
        logger.warn({ err }, 'WebSocket client connection error');
      });
    });

    logger.info('Real-time WebSocket telemetry server initialized on /ws');
  }

  public broadcast(message: WebSocketMessage): void {
    if (!this.wss) return;

    const data = JSON.stringify(message);

    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(data);
        } catch (err) {
          logger.warn({ err }, 'Failed to push message to WebSocket client');
        }
      }
    }
  }

  public broadcastJobStatus(jobId: string, status: string, queueId?: string): void {
    this.broadcast({
      type: 'JOB_STATUS_CHANGED',
      payload: { jobId, status, queueId },
      timestamp: new Date().toISOString(),
    });
  }

  public broadcastWorkerHeartbeat(workerId: string, status: string, activeJobs: number): void {
    this.broadcast({
      type: 'WORKER_HEARTBEAT',
      payload: { workerId, status, activeJobs },
      timestamp: new Date().toISOString(),
    });
  }

  public broadcastQueueMetrics(queueId: string, depth: number, throughput: number): void {
    this.broadcast({
      type: 'QUEUE_METRICS_UPDATED',
      payload: { queueId, depth, throughput },
      timestamp: new Date().toISOString(),
    });
  }

  public close(): void {
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
  }
}

export const wsBroadcaster = WebSocketBroadcaster.getInstance();
