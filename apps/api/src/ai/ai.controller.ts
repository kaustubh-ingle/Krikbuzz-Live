import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';

import { AiService } from './ai.service.js';
import { AskMatchDto } from './dto/ask-match.dto.js';

@Controller('api/matches/:matchId')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('ask')
  ask(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Body() dto: AskMatchDto,
  ) {
    return this.aiService.askMatch(matchId, dto.question.trim());
  }
}
