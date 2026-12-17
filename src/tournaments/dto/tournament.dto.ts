import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class DayConfigDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  dayNumber!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  label!: string;

  @IsOptional()
  @IsString()
  eventDate?: string | null;

  @IsString()
  @Matches(/^[0-2]\d:[0-5]\d$/, {
    message: 'startTime debe tener formato HH:MM',
  })
  startTime!: string;

  @IsString()
  @Matches(/^[0-2]\d:[0-5]\d$/, {
    message: 'endTime debe tener formato HH:MM',
  })
  endTime!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  matchCount!: number;
}

export class PreviewFixtureDto {
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(24)
  teamCount!: number;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => DayConfigDto)
  days!: DayConfigDto[];
}

export class CreateTournamentDto extends PreviewFixtureDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del campeonato es obligatorio' })
  @MaxLength(140)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  sport?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  winPoints?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  drawPoints?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  lossPoints?: number;
}

export class UpdateTeamSlotDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  slotNumber!: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  realName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  delegation?: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;
}

export class UpdateTeamsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => UpdateTeamSlotDto)
  teams!: UpdateTeamSlotDto[];
}

export class UpdateMatchScoreDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  homeScore?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  awayScore?: number | null;

  @IsOptional()
  @IsIn(['scheduled', 'played'])
  status?: 'scheduled' | 'played';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}
