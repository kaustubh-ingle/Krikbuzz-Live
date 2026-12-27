
import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { CreateBallDto } from './dto/create-ball.dto.js';
import { BallsGateway } from './balls.gateway.js';
import { PredictionsService } from '../predictions/predictions.service.js';
import { AiService } from '../ai/ai.service.js';

@Injectable()
export class BallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ballsGateway: BallsGateway,
    private readonly predictionsService: PredictionsService,
    private readonly aiService: AiService,
  ) {}

  private validateDelivery(dto: CreateBallDto): void {
    const extraType = dto.extraType;
    const isWicket = dto.isWicket ?? false;

    if (extraType && dto.extras < 1) {
      throw new BadRequestException(
        'Wide, no-ball, bye and leg-bye must have at least one extra run',
      );
    }

    if (!extraType && dto.extras !== 0) {
      throw new BadRequestException(
        'An extra type is required when extras are awarded',
      );
    }

    if (
      (extraType === 'WIDE' ||
        extraType === 'BYE' ||
        extraType === 'LEG_BYE') &&
      dto.batterRuns !== 0
    ) {
      throw new BadRequestException(
        'This delivery type cannot award batter runs',
      );
    }

    if (isWicket && !dto.wicketType) {
      throw new BadRequestException(
        'A wicket type is required when a wicket is recorded',
      );
    }

    if (!isWicket && dto.wicketType) {
      throw new BadRequestException(
        'A wicket type cannot be supplied without a wicket',
      );
    }
  }

  async addBall(matchId: string, dto: CreateBallDto) {
    this.validateDelivery(dto);

    const isLegal = !['WIDE', 'NO_BALL'].includes(
      dto.extraType ?? '',
    );

    const totalRuns = dto.batterRuns + dto.extras;
    const isWicket = dto.isWicket ?? false;

    const result = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE
        `;

        const match = await tx.match.findUnique({
          where: { id: matchId },
        });

        if (!match) {
          throw new NotFoundException('Match not found');
        }

        if (
          match.status === 'COMPLETED' ||
          match.status === 'ABANDONED'
        ) {
          throw new BadRequestException(
            'Cannot add deliveries to a completed or abandoned match',
          );
        }

        const previousBall = await tx.ball.findFirst({
          where: { matchId },
          orderBy: { seq: 'desc' },
          select: { seq: true },
        });

        const seq = (previousBall?.seq ?? 0) + 1;
        const overNumber = match.currentOver + 1;

        // Count every delivery, including wides and no-balls.
        const deliveryNumber =
          (await tx.ball.count({
            where: {
              matchId,
              innings: match.currentInnings,
              overNumber,
            },
          })) + 1;

        // Only legal deliveries count towards the six-ball over.
        let nextLegalBalls =
          match.legalBalls + (isLegal ? 1 : 0);

        let nextCurrentOver = match.currentOver;

        if (nextLegalBalls === 6) {
          nextCurrentOver += 1;
          nextLegalBalls = 0;
        }

        const ball = await tx.ball.create({
          data: {
            matchId,
            seq,
            innings: match.currentInnings,
            overNumber,
            deliveryNumber,
            batter: dto.batter.trim(),
            bowler: dto.bowler.trim(),
            batterRuns: dto.batterRuns,
            extras: dto.extras,
            totalRuns,
            extraType: dto.extraType ?? null,
            isLegal,
            isWicket,
            wicketType: dto.wicketType ?? null,
          },
        });

        const updatedMatch = await tx.match.update({
          where: { id: matchId },
          data: {
            status: 'LIVE',
            currentOver: nextCurrentOver,
            legalBalls: nextLegalBalls,
            totalRuns: {
              increment: totalRuns,
            },
            totalWickets: {
              increment: isWicket ? 1 : 0,
            },
          },
        });

        return {
          ball,
          score: {
            totalRuns: updatedMatch.totalRuns,
            totalWickets: updatedMatch.totalWickets,
            currentOver: updatedMatch.currentOver,
            legalBalls: updatedMatch.legalBalls,
            overs: `${updatedMatch.currentOver}.${updatedMatch.legalBalls}`,
          },
        };
      },
      {
        isolationLevel: 'Serializable',
      },
    );

    // Broadcast only after the database transaction commits.
    this.ballsGateway.publishBall(matchId, {
      type: 'ball',
      ...result,
    });

    void Promise.resolve(this.aiService.generateCommentary(result.ball.id)).catch(
      () => undefined,
    );

    if (result.ball.isLegal && result.score.legalBalls === 0) {
      void Promise.resolve(
        this.predictionsService.settleOver(
          matchId,
          result.ball.innings,
          result.ball.overNumber,
        ),
      ).catch(() => undefined);
    }

    return result;
  }

  async findBalls(matchId: string, since = 0) {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });

    if (!match) {
      throw new NotFoundException('Match not found');
    }

    return this.prisma.ball.findMany({
      where: {
        matchId,
        seq: { gt: since },
      },
      orderBy: { seq: 'asc' },
    });
  }
}
