
import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { CreateMatchDto } from './dto/create-match.dto.js';

@Injectable()
export class MatchesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateMatchDto) {
    if (dto.teamA.trim().toLowerCase() === dto.teamB.trim().toLowerCase()) {
      throw new BadRequestException('Teams must be different');
    }

    return this.prisma.match.create({
      data: {
        name: dto.name.trim(),
        teamA: dto.teamA.trim(),
        teamB: dto.teamB.trim(),
      },
    });
  }

  async findAll() {
    return this.prisma.match.findMany({
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        _count: {
          select: {
            balls: true,
          },
        },
      },
    });
  }

  async findOne(id: string) {
    const match = await this.prisma.match.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            balls: true,
          },
        },
      },
    });

    if (!match) {
      throw new NotFoundException(`Match with ID ${id} not found`);
    }

    return match;
  }
}
