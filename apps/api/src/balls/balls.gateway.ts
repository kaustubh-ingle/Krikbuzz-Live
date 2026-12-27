
import {
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service.js';

interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: 'FAN' | 'ADMIN';
}

interface BallEvent {
  type: 'ball';
  ball: {
    seq: number;
    [key: string]: unknown;
  };
  score?: {
    totalRuns: number;
    totalWickets: number;
    currentOver: number;
    legalBalls: number;
    overs: string;
  };
}

interface ChatEvent {
  type: 'chat:message';
  message: Record<string, unknown>;
}

interface CommentaryEvent {
  type: 'ball:commentary';
  ballId: string;
  seq: number;
  commentary: string;
}

interface ReplaySession {
  matchId: string;
  replaying: boolean;
  pending: Map<number, BallEvent>;
  lastSeq: number;
  flushing: boolean;
}

@WebSocketGateway({
  path: '/ws',
  cors: {
    origin: process.env.WEB_ORIGIN ?? true,
    credentials: true,
  },
})
@Injectable()
export class BallsGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect
{
  private readonly logger = new Logger(BallsGateway.name);

  @WebSocketServer()
  server!: Server;

  private readonly sessions = new Map<string, ReplaySession>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  afterInit(server: Server): void {
    server.use((socket, next) => {
      void this.authenticate(socket)
        .then((user) => {
          socket.data.user = user;
          next();
        })
        .catch(() => {
          next(new Error('Unauthorized'));
        });
    });
  }

  private async authenticate(socket: Socket): Promise<AuthenticatedUser> {
    const authToken = socket.handshake.auth?.token;
    const queryToken = socket.handshake.query.token;
    const authorization = socket.handshake.headers.authorization;
    const token =
      typeof authToken === 'string'
        ? authToken
        : typeof queryToken === 'string'
          ? queryToken
          : typeof authorization === 'string' && authorization.startsWith('Bearer ')
            ? authorization.slice('Bearer '.length)
            : undefined;

    if (typeof token !== 'string' || !token.trim()) {
      throw new UnauthorizedException('Missing authentication token');
    }

    const payload = await this.jwtService.verifyAsync<{
      sub: string;
      demo?: boolean;
    }>(token);

    if (!payload.sub) {
      throw new UnauthorizedException('Invalid token payload');
    }

    if (payload.demo === true && process.env.ENABLE_PUBLIC_DEMO !== 'false') {
      return {
        id: 'public-demo-viewer',
        name: 'Demo viewer',
        email: 'demo-viewer@local.invalid',
        role: 'FAN',
      };
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }

    return user;
  }

  async handleConnection(
    @ConnectedSocket() client: Socket,
  ): Promise<void> {
    try {
      const matchId = client.handshake.query.matchId;
      const sinceValue = client.handshake.query.since ?? '0';

      if (
        typeof matchId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          matchId,
        )
      ) {
        throw new Error('A valid matchId is required');
      }

      const since = Number(sinceValue);

      if (!Number.isSafeInteger(since) || since < 0) {
        throw new Error('Invalid replay sequence');
      }

      const match = await this.prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true },
      });

      if (!match) {
        throw new Error('Match not found');
      }

      const session: ReplaySession = {
        matchId,
        replaying: true,
        pending: new Map(),
        lastSeq: since,
        flushing: false,
      };

      // Register the session before joining the room and reading history.
      this.sessions.set(client.id, session);
      await client.join(this.roomName(matchId));

      const replay = await this.prisma.ball.findMany({
        where: {
          matchId,
          seq: { gt: since },
        },
        orderBy: { seq: 'asc' },
      });

      for (const ball of replay) {
        if (ball.seq <= session.lastSeq) {
          continue;
        }

        client.emit('ball', this.toBallEvent(ball));
        session.lastSeq = ball.seq;
      }

      session.replaying = false;
      await this.flushSession(client, session);

      client.emit('replay:complete', {
        matchId,
        lastSeq: session.lastSeq,
      });
    } catch (error) {
      this.logger.warn(
        `WebSocket connection rejected: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );

      client.emit('error', {
        message: 'Unable to join match stream',
      });

      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.sessions.delete(client.id);
  }

  publishBall(matchId: string, event: BallEvent): void {
    const room = this.roomName(matchId);
    const clients = this.server.sockets.adapter.rooms.get(room);

    if (!clients) {
      return;
    }

    for (const clientId of clients) {
      const session = this.sessions.get(clientId);

      if (!session) {
        continue;
      }

      if (session.replaying) {
        session.pending.set(event.ball.seq, event);
        continue;
      }

      session.pending.set(event.ball.seq, event);
      const client = this.server.sockets.sockets.get(clientId);

      if (client) {
        void this.flushSession(client, session);
      }
    }
  }

  publishChat(matchId: string, event: ChatEvent): void {
    this.server.to(this.roomName(matchId)).emit('chat:message', event);
  }

  publishCommentary(matchId: string, event: CommentaryEvent): void {
    this.server.to(this.roomName(matchId)).emit('ball:commentary', event);
  }

  private async flushSession(
    client: Socket,
    session: ReplaySession,
  ): Promise<void> {
    if (session.replaying || session.flushing) {
      return;
    }

    session.flushing = true;

    try {
      while (true) {
        const persisted = await this.prisma.ball.findMany({
          where: {
            matchId: session.matchId,
            seq: { gt: session.lastSeq },
          },
          orderBy: { seq: 'asc' },
        });

        const candidates = new Map<number, BallEvent>();

        for (const ball of persisted) {
          candidates.set(ball.seq, this.toBallEvent(ball));
        }

        for (const [seq, event] of session.pending) {
          if (seq > session.lastSeq) {
            candidates.set(seq, event);
          }
        }

        const next = candidates.get(session.lastSeq + 1);

        if (!next) {
          break;
        }

        client.emit('ball', next);
        session.pending.delete(next.ball.seq);
        session.lastSeq = next.ball.seq;
      }
    } finally {
      session.flushing = false;
    }
  }

  private toBallEvent(ball: { seq: number; [key: string]: unknown }): BallEvent {
    return {
      type: 'ball',
      ball,
    };
  }

  private roomName(matchId: string): string {
    return `match:${matchId}`;
  }
}
