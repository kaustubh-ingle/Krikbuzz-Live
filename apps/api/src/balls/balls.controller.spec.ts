
import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { BallsController } from './balls.controller.js';
import { BallsService } from './balls.service.js';

describe('BallsController', () => {
  let controller: BallsController;

  const ballsServiceMock = {
    addBall: vi.fn(),
    findBalls: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BallsController],
      providers: [
        {
          provide: BallsService,
          useValue: ballsServiceMock,
        },
      ],
    }).compile();

    controller = module.get<BallsController>(BallsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should forward a delivery to BallsService', async () => {
    const dto = {
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      batterRuns: 1,
      extras: 0,
    };

    const expected = {
      ball: { seq: 1 },
      score: { totalRuns: 1 },
    };

    ballsServiceMock.addBall.mockResolvedValue(expected);

    const result = await controller.addBall('match-1', dto);

    expect(ballsServiceMock.addBall).toHaveBeenCalledWith(
      'match-1',
      dto,
    );
    expect(result).toEqual(expected);
  });

  it('should retrieve deliveries from the requested sequence', async () => {
    const expected = [{ seq: 4 }, { seq: 5 }];

    ballsServiceMock.findBalls.mockResolvedValue(expected);

    const result = await controller.findBalls('match-1', 3);

    expect(ballsServiceMock.findBalls).toHaveBeenCalledWith(
      'match-1',
      3,
    );
    expect(result).toEqual(expected);
  });
});
