
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { MatchesService } from './matches.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('MatchesService', () => {
  let service: MatchesService;

  const prismaMock = {
    match: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchesService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    service = module.get<MatchesService>(MatchesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should create a match', async () => {
    const match = {
      id: 'match-1',
      name: 'Krikbuzz Demo Match',
      teamA: 'India',
      teamB: 'Australia',
    };

    prismaMock.match.create.mockResolvedValue(match);

    const result = await service.create({
      name: 'Krikbuzz Demo Match',
      teamA: 'India',
      teamB: 'Australia',
    });

    expect(prismaMock.match.create).toHaveBeenCalled();
    expect(result).toEqual(match);
  });

  it('should reject a match with identical teams', async () => {
    await expect(
      service.create({
        name: 'Invalid Match',
        teamA: 'India',
        teamB: ' india ',
      }),
    ).rejects.toThrow(BadRequestException);

    expect(prismaMock.match.create).not.toHaveBeenCalled();
  });

  it('should return all matches', async () => {
    const matches = [
      {
        id: 'match-1',
        name: 'Krikbuzz Demo Match',
        teamA: 'India',
        teamB: 'Australia',
      },
    ];

    prismaMock.match.findMany.mockResolvedValue(matches);

    const result = await service.findAll();

    expect(result).toEqual(matches);
    expect(prismaMock.match.findMany).toHaveBeenCalled();
  });

  it('should throw when a match does not exist', async () => {
    prismaMock.match.findUnique.mockResolvedValue(null);

    await expect(
      service.findOne('missing-match'),
    ).rejects.toThrow(NotFoundException);
  });
});
