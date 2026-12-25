import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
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

export class GeneratedMatchDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  dayNumber!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  orderInDay!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  globalOrder!: number;

  @IsString()
  @Matches(/^$|^[0-2]\d:[0-5]\d$/)
  scheduledTime!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  homeSlot!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  awaySlot!: number;
}

export class PreviewFixtureDto {
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(24)
  teamCount!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(14)
  daysCount?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DayConfigDto)
  days?: DayConfigDto[];
}

export class CreateTournamentDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del campeonato es obligatorio' })
  @MaxLength(140)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  sport?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  organizerSector?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  organizerDelegateOne?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  organizerDelegateTwo?: string;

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

export class UpdateTournamentDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(140)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  sport?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  organizerSector?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  organizerDelegateOne?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  organizerDelegateTwo?: string;
}

export class SaveFixtureOptionDto extends PreviewFixtureDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  label?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GeneratedMatchDto)
  matches?: GeneratedMatchDto[];

  @IsOptional()
  @IsObject()
  audit?: Record<string, any>;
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
  @MaxLength(120)
  delegateOne?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  delegateTwo?: string;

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
  @Max(14)
  dayNumber?: number;

  @IsOptional()
  @IsString()
  @Matches(/^$|^[0-2]\d:[0-5]\d$/, {
    message: 'scheduledTime debe ser vacío o formato HH:MM',
  })
  scheduledTime?: string;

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
  @Type(() => Number)
  @IsInt()
  @Min(0)
  homeYellowCards?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  awayYellowCards?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  homeRedCards?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  awayRedCards?: number;

  @IsOptional()
  @IsIn(['scheduled', 'first_half', 'halftime', 'second_half', 'played', 'suspended'])
  status?: 'scheduled' | 'first_half' | 'halftime' | 'second_half' | 'played' | 'suspended';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class ScheduleDayInputDto {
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

  @IsOptional()
  @IsString()
  @Matches(/^$|^[0-2]\d:[0-5]\d$/)
  startTime?: string;

  @IsOptional()
  @IsString()
  @Matches(/^$|^[0-2]\d:[0-5]\d$/)
  endTime?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  matchCount!: number;
}

export class ApplyScheduleDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ScheduleDayInputDto)
  days!: ScheduleDayInputDto[];
}

export class AddManualMatchDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  homeSlot!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  awaySlot!: number;

  @IsOptional()
  @IsString()
  @Matches(/^$|^[0-2]\d:[0-5]\d$/, {
    message: 'scheduledTime debe ser vacío o formato HH:MM',
  })
  scheduledTime?: string;

  @IsOptional()
  @IsString()
  eventDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  label?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class DrawDayMatchesDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  matchCount!: number;

  @IsOptional()
  @IsString()
  @Matches(/^$|^[0-2]\d:[0-5]\d$/)
  startTime?: string;

  @IsOptional()
  @IsString()
  @Matches(/^$|^[0-2]\d:[0-5]\d$/)
  endTime?: string;

  @IsOptional()
  @IsString()
  eventDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  label?: string;
}
