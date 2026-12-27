import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { BallsGateway } from '../balls/balls.gateway.js';

export class AiProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiProviderUnavailableError';
  }
}

interface ProviderResponse {
  commentary?: unknown;
  text?: unknown;
}

function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 280);
}

function fallbackCommentary(ball: {
  batter: string;
  bowler: string;
  batterRuns: number;
  extras: number;
  totalRuns: number;
  isWicket: boolean;
  wicketType: string | null;
}): string {
  if (ball.isWicket) {
    return `${ball.bowler} takes a wicket: ${ball.wicketType ?? 'dismissal'} of ${ball.batter}.`;
  }

  if (ball.totalRuns === 0) {
    return `${ball.bowler} to ${ball.batter}: dot ball.`;
  }

  if (ball.extras > 0 && ball.batterRuns === 0) {
    return `${ball.bowler} concedes ${ball.extras} extra run${ball.extras === 1 ? '' : 's'}.`;
  }

  return `${ball.batter} scores ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} from ${ball.bowler}.`;
}

@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: BallsGateway,
  ) {}

  async generateCommentary(ballId: string) {
    const ball = await this.prisma.ball.findUnique({
      where: { id: ballId },
      include: {
        match: { select: { id: true } },
      },
    });

    if (!ball) {
      return null;
    }

    const commentary = await this.createCommentary(ball);
    const updated = await this.prisma.ball.update({
      where: { id: ball.id },
      data: { commentary },
    });

    this.gateway.publishCommentary(ball.matchId, {
      type: 'ball:commentary',
      ballId: ball.id,
      seq: ball.seq,
      commentary: updated.commentary ?? commentary,
    });

    return updated.commentary;
  }

  async askMatch(matchId: string, question: string) {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      include: {
        balls: {
          orderBy: { seq: 'asc' },
          select: {
            seq: true,
            batter: true,
            bowler: true,
            batterRuns: true,
            extras: true,
            totalRuns: true,
            isWicket: true,
            wicketType: true,
            commentary: true,
          },
        },
      },
    });

    if (!match) {
      throw new NotFoundException('Match not found');
    }

    const normalized = question.toLowerCase();
    const unknown =
      'Unknown — the stored match data does not contain enough information to answer that.';

    if (/(score|runs|how many runs|total)/.test(normalized)) {
      return {
        answer: `${match.teamA} vs ${match.teamB}: ${match.totalRuns}/${match.totalWickets} after ${match.currentOver}.${match.legalBalls} overs.`,
        grounded: true,
      };
    }

    if (/(wicket|dismiss)/.test(normalized)) {
      return {
        answer: `The stored score shows ${match.totalWickets} wicket${match.totalWickets === 1 ? '' : 's'}.`,
        grounded: true,
      };
    }

    if (/(last ball|latest ball|what happened)/.test(normalized)) {
      const lastBall = match.balls.at(-1);

      if (!lastBall) {
        return { answer: unknown, grounded: false };
      }

      return {
        answer:
          lastBall.commentary ??
          `${lastBall.batter} scored ${lastBall.totalRuns} run${lastBall.totalRuns === 1 ? '' : 's'} from ${lastBall.bowler}.`,
        grounded: true,
      };
    }

    if (/(ball|delivery|over)/.test(normalized) && match.balls.length > 0) {
      return {
        answer: `The stored feed contains ${match.balls.length} deliveries.`,
        grounded: true,
      };
    }

    return { answer: unknown, grounded: false };
  }

  private async createCommentary(ball: {
    batter: string;
    bowler: string;
    batterRuns: number;
    extras: number;
    totalRuns: number;
    isWicket: boolean;
    wicketType: string | null;
  }): Promise<string> {
    const endpoint = process.env.AI_PROVIDER_URL;

    if (!endpoint) {
      return fallbackCommentary(ball);
    }

    const timeoutMs = Number(process.env.AI_REQUEST_TIMEOUT_MS ?? 3_000);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
      };
      const apiKey = process.env.AI_PROVIDER_API_KEY;

      if (apiKey) {
        headers.authorization = `Bearer ${apiKey}`;
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          task: 'one-line-cricket-commentary',
          context: ball,
          instruction:
            'Use only the supplied delivery data. Return one short line and do not add events or statistics.',
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`AI provider returned ${response.status}`);
      }

      const payload = (await response.json()) as ProviderResponse;
      const text =
        typeof payload.commentary === 'string'
          ? payload.commentary
          : typeof payload.text === 'string'
            ? payload.text
            : '';
      const normalized = oneLine(text);

      if (!normalized) {
        throw new Error('AI provider returned no commentary');
      }

      return normalized;
    } catch (error) {
      throw new AiProviderUnavailableError(
        error instanceof Error ? error.message : 'AI provider failed',
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
