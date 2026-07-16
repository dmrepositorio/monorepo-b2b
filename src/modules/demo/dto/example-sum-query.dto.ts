import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class ExampleSumQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  a!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  b!: number;
}

