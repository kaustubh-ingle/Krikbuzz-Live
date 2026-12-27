import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { ChatService } from './chat.service.js';
import { CreateChatMessageDto } from './dto/create-chat-message.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator.js';

@Controller('api/matches/:matchId/chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get()
  findMessages(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
  ) {
    return this.chatService.findMessages(matchId, limit);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  create(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateChatMessageDto,
  ) {
    return this.chatService.create(user.id, matchId, dto);
  }
}
