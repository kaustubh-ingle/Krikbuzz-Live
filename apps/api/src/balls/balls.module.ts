import { Module } from '@nestjs/common';
import { BallsService } from './balls.service.js';
import { BallsController } from './balls.controller.js';

@Module({
  providers: [BallsService],
  controllers: [BallsController]
})
export class BallsModule {}
