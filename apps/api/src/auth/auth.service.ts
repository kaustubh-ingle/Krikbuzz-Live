
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service.js';
import { SignupDto } from './dto/signup.dto.js';
import { LoginDto } from './dto/login.dto.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async signup(dto: SignupDto) {
    const email = dto.email.trim().toLowerCase();

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await argon2.hash(dto.password);

    try {
      const user = await this.prisma.user.create({
        data: {
          name: dto.name.trim(),
          email,
          passwordHash,
          role: 'FAN',
        },
      });

      return this.createAuthResponse(user);
    } catch (error) {
      // Also handles simultaneous signup attempts for the same email.
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email is already registered');
      }

      throw error;
    }
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user || !(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.createAuthResponse(user);
  }

  async createDemoSession() {
    if (process.env.ENABLE_PUBLIC_DEMO === 'false') {
      throw new UnauthorizedException('Public demo is disabled');
    }

    const token = await this.jwtService.signAsync(
      {
        sub: 'public-demo-viewer',
        email: 'demo-viewer@local.invalid',
        role: 'FAN',
        demo: true,
      },
      { expiresIn: '15m' },
    );

    return {
      token,
      user: {
        id: 'public-demo-viewer',
        name: 'Demo viewer',
        email: 'demo-viewer@local.invalid',
        role: 'FAN',
      },
      readOnly: true,
    };
  }

  private async createAuthResponse(user: {
    id: string;
    name: string;
    email: string;
    role: string;
  }) {
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };

    const token = await this.jwtService.signAsync(payload);

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    };
  }
}
