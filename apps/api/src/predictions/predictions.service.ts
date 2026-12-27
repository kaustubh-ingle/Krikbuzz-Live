import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { CreatePredictionDto } from './dto/create-prediction.dto.js';
import { PredictionBucket } from '../generated/prisma/enums.js';

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  ZERO_TO_FIVE: 0,
  SIX_TO_TEN: 1,
  ELEVEN_PLUS: 2,
};

function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) {
    return PredictionBucket.ZERO_TO_FIVE;
  }

  if (runs <= 10) {
    return PredictionBucket.SIX_TO_TEN;
  }

  return PredictionBucket.ELEVEN_PLUS;
}

function pointsForPrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  const distance = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actual]);

  if (distance === 0) {
    return 10;
  }

  return distance === 1 ? 3 : 0;
}

@Injectable()
export class PredictionsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, matchId: string, dto: CreatePredictionDto) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE
        `;

        const match = await tx.match.findUnique({
          where: { id: matchId },
          select: { id: true, currentInnings: true, status: true },
        });

        if (!match) {
          throw new NotFoundException('Match not found');
        }

        if (match.status === 'COMPLETED' || match.status === 'ABANDONED') {
          throw new BadRequestException(
            'Predictions are closed for this match',
          );
        }

        if (dto.innings !== match.currentInnings) {
          throw new BadRequestException(
            'Predictions must target the current innings',
          );
        }

        const overStart = await tx.ball.findFirst({
          where: {
            matchId,
            innings: dto.innings,
            overNumber: dto.over,
          },
          select: { id: true },
        });

        if (overStart) {
          throw new BadRequestException(
            'Predictions lock when the over begins',
          );
        }

        try {
          return await tx.prediction.create({
            data: {
              userId,
              matchId,
              innings: dto.innings,
              over: dto.over,
              bucket: dto.bucket,
            },
          });
        } catch (error) {
          if (
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === 'P2002'
          ) {
            throw new ConflictException(
              'You already predicted this innings and over',
            );
          }

          throw error;
        }
      },
      { isolationLevel: 'Serializable' },
    );
  }

  async settleOver(matchId: string, innings: number, over: number) {
    return this.prisma.$transaction(
      async (tx) => {
        const balls = await tx.ball.findMany({
          where: { matchId, innings, overNumber: over },
          orderBy: { seq: 'asc' },
          select: { totalRuns: true, isLegal: true },
        });

        const legalBalls = balls.filter((ball) => ball.isLegal).length;

        if (legalBalls < 6) {
          throw new BadRequestException(
            'The over cannot be settled before six legal balls',
          );
        }

        const actualBucket = bucketForRuns(
          balls.reduce((total, ball) => total + ball.totalRuns, 0),
        );
        const predictions = await tx.prediction.findMany({
          where: {
            matchId,
            innings,
            over,
            settled: false,
          },
        });

        const settled = [];

        for (const prediction of predictions) {
          const points = pointsForPrediction(prediction.bucket, actualBucket);
          settled.push(
            await tx.prediction.update({
              where: { id: prediction.id },
              data: { points, settled: true },
            }),
          );
        }

        return {
          matchId,
          innings,
          over,
          actualBucket,
          settled,
        };
      },
      { isolationLevel: 'Serializable' },
    );
  }

  async leaderboard(matchId: string, innings?: number) {
    const predictions = await this.prisma.prediction.findMany({
      where: {
        matchId,
        ...(innings === undefined ? {} : { innings }),
      },
      include: {
        user: {
          select: { id: true, name: true },
        },
      },
    });

    const totals = new Map<
      string,
      { userId: string; name: string; points: number; predictions: number }
    >();

    for (const prediction of predictions) {
      const current = totals.get(prediction.userId) ?? {
        userId: prediction.userId,
        name: prediction.user.name,
        points: 0,
        predictions: 0,
      };

      current.points += prediction.points;
      current.predictions += 1;
      totals.set(prediction.userId, current);
    }

    return [...totals.values()]
      .sort(
        (left, right) =>
          right.points - left.points ||
          right.predictions - left.predictions ||
          left.name.localeCompare(right.name),
      )
      .map((entry, index) => ({ rank: index + 1, ...entry }));
  }

  async mine(userId: string, matchId: string, innings?: number) {
    return this.prisma.prediction.findMany({
      where: {
        userId,
        matchId,
        ...(innings === undefined ? {} : { innings }),
      },
      orderBy: [{ innings: 'asc' }, { over: 'asc' }],
    });
  }
}
