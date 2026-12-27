import { Module } from '@nestjs/common';

import { BallsModule } from '../balls/balls.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { ModerationService } from './moderation.service.js';

@Module({
  imports: [BallsModule],
  controllers: [ChatController],
  providers: [ChatService, ModerationService],
})
export class ChatModule {}
