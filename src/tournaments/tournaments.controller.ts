import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard';
import {
  AddManualMatchDto,
  ApplyScheduleDto,
  CreateTournamentDto,
  DrawDayMatchesDto,
  PreviewFixtureDto,
  SaveFixtureOptionDto,
  UpdateMatchScoreDto,
  UpdateTeamsDto,
  UpdateTournamentDto,
} from './dto/tournament.dto';
import { TournamentsService } from './tournaments.service';

@Controller('tournaments')
export class TournamentsController {
  constructor(private readonly tournamentsService: TournamentsService) {}

  @Get()
  list() {
    return this.tournamentsService.listTournaments();
  }

  @Get(':id')
  detail(@Param('id', ParseIntPipe) id: number) {
    return this.tournamentsService.getTournamentDetail(id);
  }

  @Post('preview-fixture')
  @UseGuards(AdminGuard)
  previewFixture(@Body() dto: PreviewFixtureDto) {
    return this.tournamentsService.previewFixture(dto);
  }

  @Post()
  @UseGuards(AdminGuard)
  create(@Body() dto: CreateTournamentDto) {
    return this.tournamentsService.createTournament(dto);
  }

  @Patch(':id')
  @UseGuards(AdminGuard)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTournamentDto,
  ) {
    return this.tournamentsService.updateTournament(id, dto);
  }

  @Post(':id/fixtures')
  @UseGuards(AdminGuard)
  saveFixture(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SaveFixtureOptionDto,
  ) {
    return this.tournamentsService.saveFixtureOption(id, dto);
  }

  @Patch(':id/fixtures/:fixtureId')
  @UseGuards(AdminGuard)
  updateFixture(
    @Param('id', ParseIntPipe) id: number,
    @Param('fixtureId', ParseIntPipe) fixtureId: number,
    @Body() dto: SaveFixtureOptionDto,
  ) {
    return this.tournamentsService.updateFixtureOption(id, fixtureId, dto);
  }

  @Post(':id/fixtures/:fixtureId/lock')
  @UseGuards(AdminGuard)
  lockFixture(
    @Param('id', ParseIntPipe) id: number,
    @Param('fixtureId', ParseIntPipe) fixtureId: number,
  ) {
    return this.tournamentsService.lockFixtureOption(id, fixtureId);
  }

  @Post(':id/fixtures/:fixtureId/select')
  @UseGuards(AdminGuard)
  selectFixture(
    @Param('id', ParseIntPipe) id: number,
    @Param('fixtureId', ParseIntPipe) fixtureId: number,
  ) {
    return this.tournamentsService.selectFixtureOption(id, fixtureId);
  }

  @Post(':id/schedule')
  @UseGuards(AdminGuard)
  applySchedule(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ApplyScheduleDto,
  ) {
    return this.tournamentsService.applySchedule(id, dto);
  }

  @Post(':id/days/:dayNumber/matches')
  @UseGuards(AdminGuard)
  addManualMatch(
    @Param('id', ParseIntPipe) id: number,
    @Param('dayNumber', ParseIntPipe) dayNumber: number,
    @Body() dto: AddManualMatchDto,
  ) {
    return this.tournamentsService.addManualMatch(id, dayNumber, dto);
  }

  @Post(':id/days/:dayNumber/draw')
  @UseGuards(AdminGuard)
  drawDayMatches(
    @Param('id', ParseIntPipe) id: number,
    @Param('dayNumber', ParseIntPipe) dayNumber: number,
    @Body() dto: DrawDayMatchesDto,
  ) {
    return this.tournamentsService.drawDayMatches(id, dayNumber, dto);
  }

  @Delete(':id/days/:dayNumber/matches')
  @UseGuards(AdminGuard)
  clearDayMatches(
    @Param('id', ParseIntPipe) id: number,
    @Param('dayNumber', ParseIntPipe) dayNumber: number,
  ) {
    return this.tournamentsService.clearDayMatches(id, dayNumber);
  }

  @Delete(':id/fixtures/:fixtureId')
  @UseGuards(AdminGuard)
  deleteFixture(
    @Param('id', ParseIntPipe) id: number,
    @Param('fixtureId', ParseIntPipe) fixtureId: number,
  ) {
    return this.tournamentsService.deleteFixtureOption(id, fixtureId);
  }

  @Patch(':id/teams')
  @UseGuards(AdminGuard)
  updateTeams(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTeamsDto,
  ) {
    return this.tournamentsService.updateTeams(id, dto);
  }

  @Patch(':id/matches/:matchId')
  @UseGuards(AdminGuard)
  updateMatch(
    @Param('id', ParseIntPipe) id: number,
    @Param('matchId', ParseIntPipe) matchId: number,
    @Body() dto: UpdateMatchScoreDto,
  ) {
    return this.tournamentsService.updateMatchScore(id, matchId, dto);
  }

  @Delete(':id/matches/:matchId')
  @UseGuards(AdminGuard)
  deleteMatch(
    @Param('id', ParseIntPipe) id: number,
    @Param('matchId', ParseIntPipe) matchId: number,
  ) {
    return this.tournamentsService.deleteMatch(id, matchId);
  }

  @Delete(':id')
  @UseGuards(AdminGuard)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.tournamentsService.deleteTournament(id);
  }
}
