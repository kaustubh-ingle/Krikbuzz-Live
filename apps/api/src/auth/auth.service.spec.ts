
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from './auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('AuthService', () => {
  let service: AuthService;

  const mockPrismaService = {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  };

  const mockJwtService = {
    sign: vi.fn(),
    signAsync: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
        {
          provide: JwtService,
          useValue: mockJwtService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a short-lived read-only demo session without a database user', async () => {
    mockJwtService.signAsync.mockResolvedValue('demo-token');

    await expect(service.createDemoSession()).resolves.toEqual({
      token: 'demo-token',
      user: {
        id: 'public-demo-viewer',
        name: 'Demo viewer',
        email: 'demo-viewer@local.invalid',
        role: 'FAN',
      },
      readOnly: true,
    });

    expect(mockJwtService.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({ demo: true, role: 'FAN' }),
      { expiresIn: '15m' },
    );
  });
});
