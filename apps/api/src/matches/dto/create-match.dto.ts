
import {
  IsString,
  Length,
} from 'class-validator';

export class CreateMatchDto {
  @IsString()
  @Length(3, 100)
  name!: string;

  @IsString()
  @Length(2, 60)
  teamA!: string;

  @IsString()
  @Length(2, 60)
  teamB!: string;
}
