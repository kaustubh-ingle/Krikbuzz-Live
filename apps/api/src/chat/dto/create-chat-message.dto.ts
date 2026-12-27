import { IsString, Length } from 'class-validator';

export class CreateChatMessageDto {
  @IsString()
  @Length(1, 500)
  text!: string;
}
