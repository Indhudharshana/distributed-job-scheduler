import { createLogger } from '@scheduler/shared';

const logger = createLogger({ name: 'handler-registry' });

export type JobHandlerFn = (payload: Record<string, unknown>, context: { jobId: string; attemptNumber: number }) => Promise<Record<string, unknown> | void>;

export class HandlerRegistry {
  private handlers = new Map<string, JobHandlerFn>();

  constructor() {
    this.registerBuiltinHandlers();
  }

  public register(type: string, handler: JobHandlerFn): void {
    this.handlers.set(type, handler);
    logger.debug({ handlerType: type }, 'Job handler registered');
  }

  public get(type: string): JobHandlerFn {
    const handler = this.handlers.get(type);
    if (!handler) {
      // Fall back to general custom handler
      return this.handlers.get('custom')!;
    }
    return handler;
  }

  private registerBuiltinHandlers(): void {
    // 1. General custom handler
    this.register('custom', async (payload, context) => {
      logger.info({ jobId: context.jobId, payload }, 'Executing custom job handler');
      return { status: 'success', processedAt: new Date().toISOString() };
    });

    // 2. Email simulation handler
    this.register('email.welcome', async (payload, context) => {
      logger.info({ jobId: context.jobId, email: payload.email }, 'Sending welcome email');
      return { messageId: `msg_${Date.now()}`, delivered: true };
    });

    // 3. Mathematical computation handler
    this.register('computation', async (payload) => {
      const a = Number(payload.a ?? 10);
      const b = Number(payload.b ?? 20);
      return { result: a + b, computedAt: new Date().toISOString() };
    });

    // 4. Webhook dispatch simulation handler
    this.register('webhook', async (payload) => {
      const url = String(payload.url || 'https://httpbin.org/post');
      return { statusCode: 200, url, ack: true };
    });

    // 5. Deliberate failure simulation (for testing backoff & DLQ)
    this.register('fail', async (payload, context) => {
      const reason = String(payload.reason || 'Simulated fatal execution failure');
      throw new Error(`${reason} (Attempt #${context.attemptNumber})`);
    });

    // 6. Delay / sleep handler
    this.register('delay', async (payload) => {
      const ms = Number(payload.ms || 100);
      await new Promise((resolve) => setTimeout(resolve, ms));
      return { delayedMs: ms };
    });

    // 7. Echo handler
    this.register('echo', async (payload) => {
      return { ...payload, echoedAt: new Date().toISOString() };
    });
  }
}

export const handlerRegistry = new HandlerRegistry();
