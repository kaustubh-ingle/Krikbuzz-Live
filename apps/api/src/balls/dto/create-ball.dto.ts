
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Min,
} from 'class-validator';

export class CreateBallDto {
  @IsString()
  @Length(2, 60)
  batter!: string;

  @IsString()
  @Length(2, 60)
  bowler!: string;

  @IsInt()
  @Min(0)
  batterRuns!: number;

  @IsInt()
  @Min(0)
  extras!: number;

  @IsOptional()
  @IsIn(['WIDE', 'NO_BALL', 'BYE', 'LEG_BYE'])
  extraType?: string;

  @IsOptional()
  @IsBoolean()
  isWicket?: boolean;

  @IsOptional()
  @IsIn([
    'BOWLED',
    'CAUGHT',
    'LBW',
    'RUN_OUT',
    'STUMPED',
    'HIT_WICKET',
    'OTHER',
  ])
  wicketType?: string;
}
