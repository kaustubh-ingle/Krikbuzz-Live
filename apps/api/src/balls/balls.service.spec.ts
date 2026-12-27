
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { BallsService } from './balls.service.js';
import { BallsGateway } from './balls.gateway.js';
import { PredictionsService } from '../predictions/predictions.service.js';
import { AiService } from '../ai/ai.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('BallsService', () => {
  let service: BallsService;

  const tx = {
    $queryRaw: vi.fn(),
    match: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    ball: {
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
    },
  };

  const prismaMock = {
    $transaction: vi.fn(),
  };

  const ballsGatewayMock = {
    publishBall: vi.fn(),
  };

  const predictionsServiceMock = {
    settleOver: vi.fn().mockResolvedValue(undefined),
  };

  const aiServiceMock = {
    generateCommentary: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    prismaMock.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => Promise<unknown>) =>
        callback(tx),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BallsService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        {
          provide: BallsGateway,
          useValue: ballsGatewayMock,
        },
        {
          provide: PredictionsService,
          useValue: predictionsServiceMock,
        },
        {
          provide: AiService,
          useValue: aiServiceMock,
        },
      ],
    }).compile();

    service = module.get<BallsService>(BallsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should record a legal delivery and update the score', async () => {
    tx.match.findUnique.mockResolvedValue({
      id: 'match-1',
      status: 'SCHEDULED',
      currentInnings: 1,
      currentOver: 0,
      legalBalls: 0,
      totalRuns: 0,
      totalWickets: 0,
    });

    tx.ball.findFirst.mockResolvedValue(null);
    tx.ball.count.mockResolvedValue(0);
    tx.ball.create.mockImplementation(({ data }) => Promise.resolve(data));

    tx.match.update.mockResolvedValue({
      totalRuns: 1,
      totalWickets: 0,
      currentOver: 0,
      legalBalls: 1,
    });

    const result = await service.addBall('match-1', {
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      batterRuns: 1,
      extras: 0,
    });

    expect(result.ball.seq).toBe(1);
    expect(result.ball.isLegal).toBe(true);
    expect(result.score.totalRuns).toBe(1);
    expect(result.score.overs).toBe('0.1');
    expect(aiServiceMock.generateCommentary).toHaveBeenCalledWith(
      result.ball.id,
    );
  });

  it('should count a wide as a delivery but not a legal ball', async () => {
    tx.match.findUnique.mockResolvedValue({
      id: 'match-1',
      status: 'LIVE',
      currentInnings: 1,
      currentOver: 0,
      legalBalls: 1,
      totalRuns: 1,
      totalWickets: 0,
    });

    tx.ball.findFirst.mockResolvedValue({ seq: 1 });
    tx.ball.count.mockResolvedValue(1);
    tx.ball.create.mockImplementation(({ data }) => Promise.resolve(data));

    tx.match.update.mockResolvedValue({
      totalRuns: 2,
      totalWickets: 0,
      currentOver: 0,
      legalBalls: 1,
    });

    const result = await service.addBall('match-1', {
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      batterRuns: 0,
      extras: 1,
      extraType: 'WIDE',
    });

    expect(result.ball.seq).toBe(2);
    expect(result.ball.deliveryNumber).toBe(2);
    expect(result.ball.isLegal).toBe(false);
    expect(result.score.totalRuns).toBe(2);
    expect(result.score.legalBalls).toBe(1);
    expect(result.score.overs).toBe('0.1');
  });

  it('should reject extras without an extra type', async () => {
    await expect(
      service.addBall('match-1', {
        batter: 'Rohit Sharma',
        bowler: 'Mitchell Starc',
        batterRuns: 0,
        extras: 1,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
