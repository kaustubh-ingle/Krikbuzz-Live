
import {
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';
import { Redis } from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;
  private readonly localWindows = new Map<
    string,
    { count: number; resetAt: number }
  >();

  constructor() {
    this.client = new Redis(
      process.env.REDIS_URL ?? 'redis://localhost:6379',
      {
        lazyConnect: true,
        enableOfflineQueue: false,
        connectTimeout: 500,
        maxRetriesPerRequest: 1,
        retryStrategy: () => null,
      },
    );
  }

  async ping(): Promise<string> {
    await this.ensureConnected();
    return this.client.ping();
  }

  async consumeRateLimit(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<boolean> {
    try {
      await this.ensureConnected();
      const redisKey = `rate-limit:${key}`;
      const count = await this.client.incr(redisKey);

      if (count === 1) {
        await this.client.pexpire(redisKey, windowMs);
      }

      return count <= limit;
    } catch {
      const now = Date.now();
      const current = this.localWindows.get(key);

      if (!current || current.resetAt <= now) {
        this.localWindows.set(key, {
          count: 1,
          resetAt: now + windowMs,
        });
        return true;
      }

      current.count += 1;
      return current.count <= limit;
    }
  }

  private async ensureConnected(): Promise<void> {
    if (this.client.status === 'wait') {
      await this.client.connect();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status === 'ready') {
      await this.client.quit();
    } else {
      this.client.disconnect();
    }
  }
}
