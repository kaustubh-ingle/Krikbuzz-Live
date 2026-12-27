import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { PredictionsService } from './predictions.service.js';
import { CreatePredictionDto } from './dto/create-prediction.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator.js';

@Controller('api/matches/:matchId/predictions')
export class PredictionsController {
  constructor(private readonly predictionsService: PredictionsService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  create(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePredictionDto,
  ) {
    return this.predictionsService.create(user.id, matchId, dto);
  }

  @Get('leaderboard')
  leaderboard(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Query('innings', new ParseIntPipe({ optional: true })) innings?: number,
  ) {
    return this.predictionsService.leaderboard(matchId, innings);
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard)
  mine(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('innings', new ParseIntPipe({ optional: true })) innings?: number,
  ) {
    return this.predictionsService.mine(user.id, matchId, innings);
  }

  @Post('settle/:innings/:over')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  settle(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Param('innings', ParseIntPipe) innings: number,
    @Param('over', ParseIntPipe) over: number,
  ) {
    return this.predictionsService.settleOver(matchId, innings, over);
  }
}
