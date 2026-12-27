
import { Module } from '@nestjs/common';
import { BallsService } from './balls.service.js';
import { BallsController } from './balls.controller.js';
import { BallsGateway } from './balls.gateway.js';

@Module({
  providers: [BallsService, BallsGateway],
  controllers: [BallsController],
  exports: [BallsService, BallsGateway],
})
export class BallsModule {}
