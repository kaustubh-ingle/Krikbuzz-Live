import { Module } from '@nestjs/common';

import { BallsModule } from '../balls/balls.module.js';
import { AiController } from './ai.controller.js';

@Module({
  imports: [BallsModule],
  controllers: [AiController],
})
export class AiModule {}
