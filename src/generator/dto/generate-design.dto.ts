import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class GenerateDesignDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(3000)
  @Matches(/\S/, { message: 'Prompt tidak boleh hanya spasi' })
  prompt: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  designType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  targetAudience?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  preferredStyle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  tone?: string;

  @IsOptional()
  @IsString()
  @IsIn(['Landscape', 'Portrait'])
  orientation?: string;

  @IsOptional()
  @IsString()
  @IsIn(['1:1', '16:9', '5:4', '4:3', '3:2', '2:1', '9:16', '4:5', '3:4', '2:3', '1:2'])
  aspectRatio?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  brandKitId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(2048, { each: true })
  references?: string[];
}
