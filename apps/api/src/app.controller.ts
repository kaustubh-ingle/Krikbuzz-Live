
import { Controller, Get } from '@nestjs/common';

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
  getHealth() {
    // Prisma startup is awaited before the server listens, and Redis has an
    // in-memory fallback. Keep Render's readiness probe dependency-free.
    return { status: 'ok' };
  }
}
