import { Test, TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiProviderUnavailableError, AiService } from './ai.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BallsGateway } from '../balls/balls.gateway.js';

describe('AiService', () => {
  let service: AiService;

  const prismaMock = {
    ball: { findUnique: vi.fn(), update: vi.fn() },
    match: { findUnique: vi.fn() },
  };
  const gatewayMock = { publishCommentary: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AiService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: BallsGateway, useValue: gatewayMock },
      ],
    }).compile();

    service = module.get(AiService);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('generates and broadcasts a one-line commentary from stored ball data', async () => {
    const ball = {
      id: 'ball-1',
      matchId: 'match-1',
      seq: 4,
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      batterRuns: 4,
      extras: 0,
      totalRuns: 4,
      isWicket: false,
      wicketType: null,
      match: { id: 'match-1' },
    };
    prismaMock.ball.findUnique.mockResolvedValue(ball);
    prismaMock.ball.update.mockResolvedValue({
      ...ball,
      commentary: 'Rohit Sharma scores 4 runs from Mitchell Starc.',
    });

    await expect(service.generateCommentary('ball-1')).resolves.toBe(
      'Rohit Sharma scores 4 runs from Mitchell Starc.',
    );

    expect(prismaMock.ball.update).toHaveBeenCalledWith({
      where: { id: 'ball-1' },
      data: { commentary: 'Rohit Sharma scores 4 runs from Mitchell Starc.' },
    });
    expect(gatewayMock.publishCommentary).toHaveBeenCalledWith('match-1', {
      type: 'ball:commentary',
      ballId: 'ball-1',
      seq: 4,
      commentary: 'Rohit Sharma scores 4 runs from Mitchell Starc.',
    });
  });

  it('returns an explicit unknown answer when stored data is insufficient', async () => {
    prismaMock.match.findUnique.mockResolvedValue({
      teamA: 'India',
      teamB: 'Australia',
      totalRuns: 0,
      totalWickets: 0,
      currentOver: 0,
      legalBalls: 0,
      balls: [],
    });

    await expect(
      service.askMatch('match-1', 'What happened on the last ball?'),
    ).resolves.toEqual({
      answer:
        'Unknown — the stored match data does not contain enough information to answer that.',
      grounded: false,
    });
  });

  it('answers score questions only from the stored match aggregate', async () => {
    prismaMock.match.findUnique.mockResolvedValue({
      teamA: 'India',
      teamB: 'Australia',
      totalRuns: 42,
      totalWickets: 2,
      currentOver: 6,
      legalBalls: 3,
      balls: [],
    });

    await expect(service.askMatch('match-1', 'What is the score?')).resolves.toEqual(
      {
        answer: 'India vs Australia: 42/2 after 6.3 overs.',
        grounded: true,
      },
    );
  });

  it('surfaces a provider timeout instead of inventing commentary', async () => {
    vi.stubEnv('AI_PROVIDER_URL', 'https://provider.invalid/commentary');
    vi.stubEnv('AI_REQUEST_TIMEOUT_MS', '10');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network timeout'));

    prismaMock.ball.findUnique.mockResolvedValue({
      id: 'ball-1',
      matchId: 'match-1',
      seq: 1,
      batter: 'Batter',
      bowler: 'Bowler',
      batterRuns: 0,
      extras: 0,
      totalRuns: 0,
      isWicket: false,
      wicketType: null,
      match: { id: 'match-1' },
    });

    await expect(service.generateCommentary('ball-1')).rejects.toBeInstanceOf(
      AiProviderUnavailableError,
    );
    expect(prismaMock.ball.update).not.toHaveBeenCalled();
    expect(gatewayMock.publishCommentary).not.toHaveBeenCalled();
  });
});
