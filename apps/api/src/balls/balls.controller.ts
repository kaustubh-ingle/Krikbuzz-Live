
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  ParseIntPipe,
  DefaultValuePipe,
  UseGuards,
} from '@nestjs/common';

import { BallsService } from './balls.service.js';
import { CreateBallDto } from './dto/create-ball.dto.js';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';

@Controller('api/matches/:matchId/balls')
@UseGuards(JwtAuthGuard)
export class BallsController {
  constructor(private readonly ballsService: BallsService) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  addBall(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Body() dto: CreateBallDto,
  ) {
    return this.ballsService.addBall(matchId, dto);
  }

  @Get()
  findBalls(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Query('since', new DefaultValuePipe(0), ParseIntPipe) since: number,
  ) {
    return this.ballsService.findBalls(matchId, since);
  }
}
