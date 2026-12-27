import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PredictionsService } from './predictions.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PredictionBucket } from '../generated/prisma/enums.js';

describe('PredictionsService', () => {
  let service: PredictionsService;

  const tx = {
    $queryRaw: vi.fn(),
    match: { findUnique: vi.fn() },
    ball: { findFirst: vi.fn(), findMany: vi.fn() },
    prediction: {
      create: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
  };
  const prismaMock = {
    $transaction: vi.fn(),
    prediction: { findMany: vi.fn() },
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => Promise<unknown>) =>
        callback(tx),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PredictionsService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get(PredictionsService);
  });

  it('creates one prediction for an unlocked over transactionally', async () => {
    tx.match.findUnique.mockResolvedValue({
      id: 'match-1',
      currentInnings: 1,
      status: 'LIVE',
    });
    tx.ball.findFirst.mockResolvedValue(null);
    tx.prediction.create.mockResolvedValue({
      id: 'prediction-1',
      bucket: PredictionBucket.SIX_TO_TEN,
    });

    const result = await service.create('user-1', 'match-1', {
      innings: 1,
      over: 2,
      bucket: PredictionBucket.SIX_TO_TEN,
    });

    expect(result.id).toBe('prediction-1');
    expect(tx.prediction.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        matchId: 'match-1',
        innings: 1,
        over: 2,
        bucket: PredictionBucket.SIX_TO_TEN,
      },
    });
    expect(prismaMock.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'Serializable' },
    );
  });

  it('locks a prediction after the first ball of its over exists', async () => {
    tx.match.findUnique.mockResolvedValue({
      id: 'match-1',
      currentInnings: 1,
      status: 'LIVE',
    });
    tx.ball.findFirst.mockResolvedValue({ id: 'ball-1' });

    await expect(
      service.create('user-1', 'match-1', {
        innings: 1,
        over: 2,
        bucket: PredictionBucket.ZERO_TO_FIVE,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(tx.prediction.create).not.toHaveBeenCalled();
  });

  it('translates the database uniqueness constraint into a conflict', async () => {
    tx.match.findUnique.mockResolvedValue({
      id: 'match-1',
      currentInnings: 1,
      status: 'LIVE',
    });
    tx.ball.findFirst.mockResolvedValue(null);
    tx.prediction.create.mockRejectedValue({ code: 'P2002' });

    await expect(
      service.create('user-1', 'match-1', {
        innings: 1,
        over: 1,
        bucket: PredictionBucket.ELEVEN_PLUS,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('settles an over with exact and adjacent scoring', async () => {
    tx.ball.findMany.mockResolvedValue([
      { totalRuns: 6, isLegal: true },
      { totalRuns: 1, isLegal: true },
      { totalRuns: 1, isLegal: true },
      { totalRuns: 1, isLegal: true },
      { totalRuns: 1, isLegal: true },
      { totalRuns: 1, isLegal: true },
    ]);
    tx.prediction.findMany.mockResolvedValue([
      { id: 'p-exact', bucket: PredictionBucket.ELEVEN_PLUS },
      { id: 'p-adjacent', bucket: PredictionBucket.SIX_TO_TEN },
      { id: 'p-far', bucket: PredictionBucket.ZERO_TO_FIVE },
    ]);
    tx.prediction.update.mockImplementation(({ where, data }) =>
      Promise.resolve({ id: where.id, ...data }),
    );

    const result = await service.settleOver('match-1', 1, 1);

    expect(result.actualBucket).toBe(PredictionBucket.ELEVEN_PLUS);
    expect(tx.prediction.update.mock.calls.map(([call]) => call.data)).toEqual([
      { points: 10, settled: true },
      { points: 3, settled: true },
      { points: 0, settled: true },
    ]);
  });

  it('orders the leaderboard by points, count, then stable name', async () => {
    prismaMock.prediction.findMany.mockResolvedValue([
      {
        userId: 'u-zed',
        points: 3,
        user: { id: 'u-zed', name: 'Zed' },
      },
      {
        userId: 'u-amy',
        points: 10,
        user: { id: 'u-amy', name: 'Amy' },
      },
      {
        userId: 'u-bea',
        points: 10,
        user: { id: 'u-bea', name: 'Bea' },
      },
      {
        userId: 'u-amy',
        points: 0,
        user: { id: 'u-amy', name: 'Amy' },
      },
    ]);

    await expect(service.leaderboard('match-1')).resolves.toEqual([
      {
        rank: 1,
        userId: 'u-amy',
        name: 'Amy',
        points: 10,
        predictions: 2,
      },
      {
        rank: 2,
        userId: 'u-bea',
        name: 'Bea',
        points: 10,
        predictions: 1,
      },
      {
        rank: 3,
        userId: 'u-zed',
        name: 'Zed',
        points: 3,
        predictions: 1,
      },
    ]);
  });
});
