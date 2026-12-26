
import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { MatchesController } from './matches.controller.js';
import { MatchesService } from './matches.service.js';

describe('MatchesController', () => {
  let controller: MatchesController;

  const matchesServiceMock = {
    create: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MatchesController],
      providers: [
        {
          provide: MatchesService,
          useValue: matchesServiceMock,
        },
      ],
    }).compile();

    controller = module.get<MatchesController>(MatchesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should forward match creation to MatchesService', async () => {
    const dto = {
      name: 'Krikbuzz Demo Match',
      teamA: 'India',
      teamB: 'Australia',
    };

    const expected = { id: 'match-1', ...dto };

    matchesServiceMock.create.mockResolvedValue(expected);

    const result = await controller.create(dto);

    expect(matchesServiceMock.create).toHaveBeenCalledWith(dto);
    expect(result).toEqual(expected);
  });

  it('should retrieve all matches', async () => {
    const expected = [{ id: 'match-1' }];

    matchesServiceMock.findAll.mockResolvedValue(expected);

    const result = await controller.findAll();

    expect(result).toEqual(expected);
  });

  it('should retrieve a match by ID', async () => {
    const expected = { id: 'match-1', name: 'Krikbuzz Demo Match' };

    matchesServiceMock.findOne.mockResolvedValue(expected);

    const result = await controller.findOne('match-1');

    expect(matchesServiceMock.findOne).toHaveBeenCalledWith('match-1');
    expect(result).toEqual(expected);
  });
});
