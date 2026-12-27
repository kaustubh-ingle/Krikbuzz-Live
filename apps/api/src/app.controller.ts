
import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';

import { AppService } from './app.service.js';
import { PrismaService } from './prisma/prisma.service.js';
import { RedisService } from './redis/redis.service.js';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('api/health')
  async getHealth() {
    const [database, redis] = await Promise.allSettled([
      this.prisma.$queryRaw`SELECT 1`,
      this.redis.ping(),
    ]);

    const databaseConnected = database.status === 'fulfilled';
    const redisConnected = redis.status === 'fulfilled';

    const health = {
      status: databaseConnected ? 'ok' : 'error',
      database: databaseConnected ? 'connected' : 'disconnected',
      redis: redisConnected ? 'connected' : 'disconnected',
    };

    // Redis is an optional cache/rate-limit dependency. RedisService falls
    // back to an in-memory limiter when it is unavailable, so it should not
    // make Render's readiness check fail.
    if (!databaseConnected) {
      throw new ServiceUnavailableException(health);
    }

    return health;
  }
}
