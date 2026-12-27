import { IsEnum, IsInt, Min } from 'class-validator';

import { PredictionBucket } from '../../generated/prisma/enums.js';

export class CreatePredictionDto {
  @IsInt()
  @Min(1)
  innings!: number;

  @IsInt()
  @Min(1)
  over!: number;

  @IsEnum(PredictionBucket)
  bucket!: PredictionBucket;
}
