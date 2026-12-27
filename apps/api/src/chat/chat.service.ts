import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { BallsGateway } from '../balls/balls.gateway.js';
import { CreateChatMessageDto } from './dto/create-chat-message.dto.js';
import {
  ModerationService,
  ModerationUnavailableError,
} from './moderation.service.js';

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly moderation: ModerationService,
    private readonly gateway: BallsGateway,
  ) {}

  async create(userId: string, matchId: string, dto: CreateChatMessageDto) {
    const text = dto.text.trim();

    if (!text) {
      throw new BadRequestException('Message cannot be blank');
    }

    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });

    if (!match) {
      throw new NotFoundException('Match not found');
    }

    const allowed = await this.redis.consumeRateLimit(
      `chat:${userId}`,
      5,
      10_000,
    );

    if (!allowed) {
      throw new HttpException(
        'Chat is limited to five messages every ten seconds',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    let moderation;

    try {
      moderation = await this.moderation.moderate(text);
    } catch (error) {
      if (error instanceof ModerationUnavailableError) {
        throw new ServiceUnavailableException(
          'Chat moderation is temporarily unavailable',
        );
      }

      throw error;
    }

    if (moderation.flagged) {
      await this.prisma.chatMessage.create({
        data: {
          userId,
          matchId,
          text,
          status: 'REJECTED',
        },
      });

      throw new UnprocessableEntityException(
        moderation.reason ?? 'Message was rejected by moderation',
      );
    }

    const message = await this.prisma.chatMessage.create({
      data: {
        userId,
        matchId,
        text,
        status: 'APPROVED',
      },
      include: {
        user: { select: { id: true, name: true } },
      },
    });

    this.gateway.publishChat(matchId, {
      type: 'chat:message',
      message,
    });

    return message;
  }

  async findMessages(matchId: string, limit = 50) {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });

    if (!match) {
      throw new NotFoundException('Match not found');
    }

    return this.prisma.chatMessage.findMany({
      where: { matchId, status: 'APPROVED' },
      orderBy: { createdAt: 'asc' },
      take: Math.min(Math.max(limit, 1), 100),
      include: {
        user: { select: { id: true, name: true } },
      },
    });
  }
}
