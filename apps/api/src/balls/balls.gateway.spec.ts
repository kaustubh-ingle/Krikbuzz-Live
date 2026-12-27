import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server, Socket } from 'socket.io';

import { BallsGateway } from './balls.gateway.js';

function makeClient(
  id: string,
  matchId: string,
  since: number,
): Socket {
  return {
    id,
    handshake: {
      auth: { token: 'signed-token' },
      query: { matchId, since: String(since) },
      headers: {},
    },
    join: vi.fn().mockResolvedValue(undefined),
    emit: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as Socket;
}

function makeServer(client: Socket, matchId: string): Server {
  return {
    sockets: {
      adapter: {
        rooms: new Map([[`match:${matchId}`, new Set([client.id])]]),
      },
      sockets: new Map([[client.id, client]]),
    },
  } as unknown as Server;
}

describe('BallsGateway', () => {
  const jwtService = {
    verifyAsync: vi.fn(),
  };
  const prisma = {
    user: { findUnique: vi.fn() },
    match: { findUnique: vi.fn() },
    ball: { findMany: vi.fn() },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('replays history and hands off to live delivery without gaps or duplicates', async () => {
    const matchId = '11111111-1111-4111-8111-111111111111';
    const client = makeClient('client-1', matchId, 0);
    const gateway = new BallsGateway(jwtService as never, prisma as never);
    gateway.server = makeServer(client, matchId);

    prisma.match.findUnique.mockResolvedValue({ id: matchId });

    let releaseReplay!: (balls: Array<{ seq: number }>) => void;
    let findManyCalls = 0;
    prisma.ball.findMany.mockImplementation(() => {
      findManyCalls += 1;

      if (findManyCalls === 1) {
        return new Promise((resolve) => {
          releaseReplay = resolve;
        });
      }

      return Promise.resolve([{ seq: 3 }]);
    });

    const connection = gateway.handleConnection(client);

    await vi.waitFor(() => {
      expect(prisma.ball.findMany).toHaveBeenCalledTimes(1);
    });

    gateway.publishBall(matchId, {
      type: 'ball',
      ball: { seq: 3 },
      score: {
        totalRuns: 3,
        totalWickets: 0,
        currentOver: 0,
        legalBalls: 3,
        overs: '0.3',
      },
    });

    releaseReplay([{ seq: 1 }, { seq: 2 }]);
    await connection;

    const ballEvents = vi
      .mocked(client.emit)
      .mock.calls.filter(([event]) => event === 'ball')
      .map(([, payload]) => (payload as { ball: { seq: number } }).ball.seq);

    expect(ballEvents).toEqual([1, 2, 3]);
    expect(ballEvents).toEqual([...new Set(ballEvents)]);
    expect(client.emit).toHaveBeenLastCalledWith('replay:complete', {
      matchId,
      lastSeq: 3,
    });
  });

  it('reconnects from the last acknowledged sequence in ascending order', async () => {
    const matchId = '22222222-2222-4222-8222-222222222222';
    const client = makeClient('client-2', matchId, 2);
    const gateway = new BallsGateway(jwtService as never, prisma as never);
    gateway.server = makeServer(client, matchId);

    prisma.match.findUnique.mockResolvedValue({ id: matchId });
    prisma.ball.findMany.mockResolvedValue([{ seq: 3 }, { seq: 4 }]);

    await gateway.handleConnection(client);

    const ballEvents = vi
      .mocked(client.emit)
      .mock.calls.filter(([event]) => event === 'ball')
      .map(([, payload]) => (payload as { ball: { seq: number } }).ball.seq);

    expect(ballEvents).toEqual([3, 4]);
    expect(client.emit).toHaveBeenLastCalledWith('replay:complete', {
      matchId,
      lastSeq: 4,
    });
  });

  it('rejects a missing websocket token before a match is joined', async () => {
    const use = vi.fn();
    const gateway = new BallsGateway(jwtService as never, prisma as never);

    gateway.afterInit({ use } as never);
    const middleware = use.mock.calls[0][0] as (
      socket: Socket,
      next: (error?: Error) => void,
    ) => void;
    const client = makeClient(
      'client-3',
      '33333333-3333-4333-8333-333333333333',
      0,
    );
    client.handshake.auth = {};

    const error = await new Promise<Error | undefined>((resolve) => {
      middleware(client, resolve);
    });

    expect(error).toBeInstanceOf(Error);
    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
  });
});
