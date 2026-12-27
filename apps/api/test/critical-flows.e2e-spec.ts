import { INestApplication, ExecutionContext, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PredictionsController } from '../src/predictions/predictions.controller.js';
import { PredictionsService } from '../src/predictions/predictions.service.js';
import { ChatController } from '../src/chat/chat.controller.js';
import { ChatService } from '../src/chat/chat.service.js';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard.js';

describe('critical API flows (integration)', () => {
  let app: INestApplication;
  const predictionsService = {
    create: vi.fn(),
    leaderboard: vi.fn(),
    mine: vi.fn(),
    settleOver: vi.fn(),
  };
  const chatService = {
    create: vi.fn(),
    findMessages: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    predictionsService.create.mockResolvedValue({ id: 'prediction-1' });
    predictionsService.leaderboard.mockResolvedValue([
      { rank: 1, userId: 'user-1', name: 'Fan', points: 10, predictions: 1 },
    ]);
    chatService.create.mockResolvedValue({
      id: 'message-1',
      text: 'Hello fans',
      status: 'APPROVED',
    });
    chatService.findMessages.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PredictionsController, ChatController],
      providers: [
        { provide: PredictionsService, useValue: predictionsService },
        { provide: ChatService, useValue: chatService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest().user = {
            id: 'user-1',
            name: 'Fan',
            email: 'fan@example.com',
            role: 'FAN',
          };
          return true;
        },
      })
      .compile();

    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('submits a protected prediction and exposes the public leaderboard', async () => {
    const matchId = '11111111-1111-4111-8111-111111111111';

    await request(app.getHttpServer())
      .post(`/api/matches/${matchId}/predictions`)
      .send({ innings: 1, over: 1, bucket: 'SIX_TO_TEN' })
      .expect(201)
      .expect({ id: 'prediction-1' });

    expect(predictionsService.create).toHaveBeenCalledWith('user-1', matchId, {
      innings: 1,
      over: 1,
      bucket: 'SIX_TO_TEN',
    });

    await request(app.getHttpServer())
      .get(`/api/matches/${matchId}/predictions/leaderboard`)
      .expect(200)
      .expect([
        { rank: 1, userId: 'user-1', name: 'Fan', points: 10, predictions: 1 },
      ]);
  });

  it('persists a protected chat post and keeps chat history public', async () => {
    const matchId = '22222222-2222-4222-8222-222222222222';

    await request(app.getHttpServer())
      .post(`/api/matches/${matchId}/chat`)
      .send({ text: 'Hello fans' })
      .expect(201)
      .expect({ id: 'message-1', text: 'Hello fans', status: 'APPROVED' });

    expect(chatService.create).toHaveBeenCalledWith('user-1', matchId, {
      text: 'Hello fans',
    });

    await request(app.getHttpServer())
      .get(`/api/matches/${matchId}/chat`)
      .expect(200)
      .expect([]);
  });
});
