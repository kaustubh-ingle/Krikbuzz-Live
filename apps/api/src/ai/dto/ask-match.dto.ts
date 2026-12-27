import { IsString, Length } from 'class-validator';

export class AskMatchDto {
  @IsString()
  @Length(1, 300)
  question!: string;
}
