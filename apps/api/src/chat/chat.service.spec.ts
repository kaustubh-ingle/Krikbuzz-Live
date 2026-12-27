import { Test, TestingModule } from '@nestjs/testing';
import {
  ServiceUnavailableException,
  HttpException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatService } from './chat.service.js';
import {
  ModerationService,
  ModerationUnavailableError,
} from './moderation.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { BallsGateway } from '../balls/balls.gateway.js';

describe('ChatService', () => {
  let service: ChatService;

  const prismaMock = {
    match: { findUnique: vi.fn() },
    chatMessage: { create: vi.fn(), findMany: vi.fn() },
  };
  const redisMock = { consumeRateLimit: vi.fn() };
  const moderationMock = { moderate: vi.fn() };
  const gatewayMock = { publishChat: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    prismaMock.match.findUnique.mockResolvedValue({ id: 'match-1' });
    redisMock.consumeRateLimit.mockResolvedValue(true);
    moderationMock.moderate.mockResolvedValue({ flagged: false });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: RedisService, useValue: redisMock },
        { provide: ModerationService, useValue: moderationMock },
        { provide: BallsGateway, useValue: gatewayMock },
      ],
    }).compile();

    service = module.get(ChatService);
  });

  it('persists approved messages and broadcasts only after persistence', async () => {
    const message = {
      id: 'message-1',
      text: 'Great over!',
      status: 'APPROVED',
      user: { id: 'user-1', name: 'Fan' },
    };
    prismaMock.chatMessage.create.mockResolvedValue(message);

    await expect(
      service.create('user-1', 'match-1', { text: '  Great over! ' }),
    ).resolves.toEqual(message);

    expect(prismaMock.chatMessage.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        matchId: 'match-1',
        text: 'Great over!',
        status: 'APPROVED',
      },
      include: { user: { select: { id: true, name: true } } },
    });
    expect(gatewayMock.publishChat).toHaveBeenCalledWith('match-1', {
      type: 'chat:message',
      message,
    });
    expect(redisMock.consumeRateLimit).toHaveBeenCalledWith(
      'chat:user-1',
      5,
      10_000,
    );
  });

  it('stores abusive messages as rejected and never broadcasts them', async () => {
    moderationMock.moderate.mockResolvedValue({
      flagged: true,
      reason: 'abusive language',
    });
    prismaMock.chatMessage.create.mockResolvedValue({ id: 'rejected-1' });

    await expect(
      service.create('user-1', 'match-1', { text: 'You are an idiot' }),
    ).rejects.toThrow(UnprocessableEntityException);

    expect(prismaMock.chatMessage.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        matchId: 'match-1',
        text: 'You are an idiot',
        status: 'REJECTED',
      },
    });
    expect(gatewayMock.publishChat).not.toHaveBeenCalled();
  });

  it('returns 503 and does not persist or broadcast when moderation fails', async () => {
    moderationMock.moderate.mockRejectedValue(
      new ModerationUnavailableError('provider timeout'),
    );

    await expect(
      service.create('user-1', 'match-1', { text: 'Hello fans' }),
    ).rejects.toThrow(ServiceUnavailableException);

    expect(prismaMock.chatMessage.create).not.toHaveBeenCalled();
    expect(gatewayMock.publishChat).not.toHaveBeenCalled();
  });

  it('enforces the five-message ten-second rate limit before moderation', async () => {
    redisMock.consumeRateLimit.mockResolvedValue(false);

    await expect(
      service.create('user-1', 'match-1', { text: 'Too many messages' }),
    ).rejects.toThrow(HttpException);

    expect(moderationMock.moderate).not.toHaveBeenCalled();
    expect(prismaMock.chatMessage.create).not.toHaveBeenCalled();
    expect(gatewayMock.publishChat).not.toHaveBeenCalled();
  });

  it('returns only approved history with a bounded page size', async () => {
    const history = [{ id: 'message-1', status: 'APPROVED' }];
    prismaMock.chatMessage.findMany.mockResolvedValue(history);

    await expect(service.findMessages('match-1', 999)).resolves.toEqual(history);

    expect(prismaMock.chatMessage.findMany).toHaveBeenCalledWith({
      where: { matchId: 'match-1', status: 'APPROVED' },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: { user: { select: { id: true, name: true } } },
    });
  });
});
