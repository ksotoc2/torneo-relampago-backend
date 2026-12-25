import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import {
  computePunctualSchedule,
  FixtureAudit,
  generateDayDraw,
  generateSingleListFixture,
  generateTournamentFixture,
} from '../fixture/fixture-generator';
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

const TEAM_PALETTE = [
  '#f97316',
  '#2563eb',
  '#dc2626',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#db2777',
  '#4f46e5',
  '#059669',
  '#ea580c',
  '#0284c7',
  '#9333ea',
];

export interface StandingRow {
  slotNumber: number;
  placeholderName: string;
  realName: string | null;
  delegateOne: string;
  delegateTwo: string;
  displayName: string;
  color: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  suspended: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  yellowCards: number;
  redCards: number;
  points: number;
}

@Injectable()
export class TournamentsService {
  constructor(private readonly db: DatabaseService) {}

  private buildDefaultDaysConfig(daysCount: number) {
    return Array.from({ length: daysCount }, (_, i) => ({
      dayNumber: i + 1,
      label: `Día ${i + 1}`,
      eventDate: null,
      startTime: '00:00',
      endTime: '23:59',
      matchCount: 0,
    }));
  }

  previewFixture(dto: PreviewFixtureDto) {
    if (dto.days && dto.days.length > 0 && dto.days.some((d) => d.matchCount > 0)) {
      return generateTournamentFixture(dto.teamCount, dto.days);
    }
    return generateSingleListFixture(dto.teamCount, dto.daysCount ?? 3);
  }

  async listTournaments() {
    return this.db.select('tournaments', {}, 'created_at.desc,id.desc');
  }

  async getTournamentDetail(id: number) {
    const [tournament] = await this.db.select('tournaments', { id });
    if (!tournament) {
      throw new NotFoundException(`Campeonato #${id} no encontrado`);
    }

    const [days, teamSlots, matches, fixtureOptions] = await Promise.all([
      this.db.select('tournament_days', { tournament_id: id }, 'day_number.asc'),
      this.db.select('team_slots', { tournament_id: id }, 'slot_number.asc'),
      this.db.select('matches', { tournament_id: id }, 'global_order.asc'),
      this.db.select(
        'fixture_options',
        { tournament_id: id },
        'team_count.asc,created_at.desc',
      ),
    ]);

    const standings = this.computeStandings(tournament, teamSlots, matches);
    const audit = this.computeAuditFromSaved(
      Number(tournament.team_count),
      days,
      matches,
    );

    return {
      tournament,
      days,
      teamSlots,
      matches,
      standings,
      audit,
      fixtureOptions,
    };
  }

  async createTournament(dto: CreateTournamentDto) {
    const [tournament] = await this.db.insert('tournaments', {
      name: dto.name.trim(),
      sport: (dto.sport || 'Fútbol').trim(),
      organizer_sector: (dto.organizerSector || '').trim(),
      organizer_delegate_one: (dto.organizerDelegateOne || '').trim(),
      organizer_delegate_two: (dto.organizerDelegateTwo || '').trim(),
      team_count: 6,
      days_count: 3,
      win_points: dto.winPoints ?? 3,
      draw_points: dto.drawPoints ?? 1,
      loss_points: dto.lossPoints ?? 0,
      status: 'draft',
    });

    return this.getTournamentDetail(Number(tournament.id));
  }

  async updateTournament(id: number, dto: UpdateTournamentDto) {
    const [existing] = await this.db.select('tournaments', { id });
    if (!existing) {
      throw new NotFoundException(`Campeonato #${id} no encontrado`);
    }

    const payload: Record<string, any> = {};
    if (dto.name !== undefined) payload.name = dto.name.trim();
    if (dto.sport !== undefined) payload.sport = dto.sport.trim();
    if (dto.organizerSector !== undefined) {
      payload.organizer_sector = dto.organizerSector.trim();
    }
    if (dto.organizerDelegateOne !== undefined) {
      payload.organizer_delegate_one = dto.organizerDelegateOne.trim();
    }
    if (dto.organizerDelegateTwo !== undefined) {
      payload.organizer_delegate_two = dto.organizerDelegateTwo.trim();
    }

    if (Object.keys(payload).length > 0) {
      await this.db.update('tournaments', { id }, payload);
    }

    return this.getTournamentDetail(id);
  }

  async saveFixtureOption(tournamentId: number, dto: SaveFixtureOptionDto) {
    const [tournament] = await this.db.select('tournaments', {
      id: tournamentId,
    });
    if (!tournament) {
      throw new NotFoundException(`Campeonato #${tournamentId} no encontrado`);
    }

    const daysCount =
      dto.daysCount ?? (dto.days && dto.days.length > 0 ? dto.days.length : 3);
    const daysConfig =
      dto.days && dto.days.length > 0
        ? dto.days
        : this.buildDefaultDaysConfig(daysCount);

    const expectedMatches = (dto.teamCount * (dto.teamCount - 1)) / 2;
    let matchesData = dto.matches;
    let auditData = dto.audit;

    if (!matchesData || matchesData.length !== expectedMatches) {
      const generated = generateSingleListFixture(dto.teamCount, daysCount);
      matchesData = generated.matches;
      auditData = generated.audit;
    } else if (!auditData) {
      auditData = this.computeAuditFromGenerated(
        dto.teamCount,
        daysConfig,
        matchesData,
      );
    }

    const label =
      (dto.label || '').trim() ||
      `Fixture ${dto.teamCount} equipos (${daysCount} días)`;

    await this.db.insert('fixture_options', {
      tournament_id: tournamentId,
      label,
      team_count: dto.teamCount,
      days_count: daysCount,
      days_config: daysConfig,
      matches_data: matchesData,
      audit_data: auditData,
      is_locked: false,
      is_selected: false,
    });

    return this.getTournamentDetail(tournamentId);
  }

  async updateFixtureOption(
    tournamentId: number,
    fixtureId: number,
    dto: SaveFixtureOptionDto,
  ) {
    const [option] = await this.db.select('fixture_options', {
      id: fixtureId,
      tournament_id: tournamentId,
    });
    if (!option) {
      throw new NotFoundException(`Opción de fixture #${fixtureId} no encontrada`);
    }
    if (option.is_locked) {
      throw new BadRequestException(
        'Este fixture ya está fijado y no se puede modificar.',
      );
    }

    const daysCount =
      dto.daysCount ??
      (dto.days && dto.days.length > 0
        ? dto.days.length
        : Number(option.days_count || 3));
    const daysConfig =
      dto.days && dto.days.length > 0
        ? dto.days
        : this.buildDefaultDaysConfig(daysCount);

    const expectedMatches = (dto.teamCount * (dto.teamCount - 1)) / 2;
    let matchesData = dto.matches;
    let auditData = dto.audit;

    if (!matchesData || matchesData.length !== expectedMatches) {
      const generated = generateSingleListFixture(dto.teamCount, daysCount);
      matchesData = generated.matches;
      auditData = generated.audit;
    } else if (!auditData) {
      auditData = this.computeAuditFromGenerated(
        dto.teamCount,
        daysConfig,
        matchesData,
      );
    }

    await this.db.update(
      'fixture_options',
      { id: fixtureId, tournament_id: tournamentId },
      {
        label:
          (dto.label || '').trim() ||
          option.label ||
          `Fixture ${dto.teamCount} equipos`,
        team_count: dto.teamCount,
        days_count: daysCount,
        days_config: daysConfig,
        matches_data: matchesData,
        audit_data: auditData,
      },
    );

    return this.getTournamentDetail(tournamentId);
  }

  async lockFixtureOption(tournamentId: number, fixtureId: number) {
    const [option] = await this.db.select('fixture_options', {
      id: fixtureId,
      tournament_id: tournamentId,
    });
    if (!option) {
      throw new NotFoundException(`Opción de fixture #${fixtureId} no encontrada`);
    }

    if (!option.is_locked) {
      await this.db.update(
        'fixture_options',
        { id: fixtureId, tournament_id: tournamentId },
        { is_locked: true },
      );
    }

    return this.getTournamentDetail(tournamentId);
  }

  async deleteFixtureOption(tournamentId: number, fixtureId: number) {
    const [option] = await this.db.select('fixture_options', {
      id: fixtureId,
      tournament_id: tournamentId,
    });
    if (!option) {
      throw new NotFoundException(`Opción de fixture #${fixtureId} no encontrada`);
    }
    if (option.is_locked || option.is_selected) {
      throw new BadRequestException(
        'No se puede eliminar un fixture que ya fue fijado o seleccionado.',
      );
    }

    await this.db.delete('fixture_options', {
      id: fixtureId,
      tournament_id: tournamentId,
    });

    return this.getTournamentDetail(tournamentId);
  }

  async selectFixtureOption(tournamentId: number, fixtureId: number) {
    const [option] = await this.db.select('fixture_options', {
      id: fixtureId,
      tournament_id: tournamentId,
    });
    if (!option) {
      throw new NotFoundException(`Opción de fixture #${fixtureId} no encontrada`);
    }
    if (!option.is_locked) {
      throw new BadRequestException(
        'Primero debes fijar este fixture para que no se pueda modificar antes de seleccionarlo como oficial.',
      );
    }

    const daysConfig: any[] = Array.isArray(option.days_config)
      ? option.days_config
      : [];
    const matchesData: any[] = Array.isArray(option.matches_data)
      ? option.matches_data
      : [];
    const teamCount = Number(option.team_count);

    // Mark only this fixture as selected
    await this.db.update(
      'fixture_options',
      { tournament_id: tournamentId },
      { is_selected: false },
    );
    await this.db.update(
      'fixture_options',
      { id: fixtureId, tournament_id: tournamentId },
      { is_selected: true },
    );

    // Update tournament metadata
    await this.db.update(
      'tournaments',
      { id: tournamentId },
      {
        team_count: teamCount,
        days_count: daysConfig.length,
        active_fixture_id: fixtureId,
        status: 'active',
      },
    );

    // Replace active days & matches from the frozen option
    await this.db.delete('tournament_days', { tournament_id: tournamentId });
    await this.db.delete('matches', { tournament_id: tournamentId });

    if (daysConfig.length > 0) {
      await this.db.insert(
        'tournament_days',
        daysConfig.map((d) => ({
          tournament_id: tournamentId,
          day_number: Number(d.dayNumber),
          label: String(d.label || `Día ${d.dayNumber}`).trim(),
          event_date: d.eventDate || null,
          start_time: d.startTime,
          end_time: d.endTime,
          match_count: Number(d.matchCount),
        })),
      );
    }

    // Preserve any existing team names / delegates when resizing team_slots
    const existingSlots = await this.db.select(
      'team_slots',
      { tournament_id: tournamentId },
      'slot_number.asc',
    );
    const bySlot = new Map<number, any>(
      existingSlots.map((s) => [Number(s.slot_number), s]),
    );
    await this.db.delete('team_slots', { tournament_id: tournamentId });
    await this.db.insert(
      'team_slots',
      Array.from({ length: teamCount }, (_, idx) => {
        const slotNum = idx + 1;
        const prev = bySlot.get(slotNum);
        return {
          tournament_id: tournamentId,
          slot_number: slotNum,
          placeholder_name: `Equipo ${slotNum}`,
          real_name: prev?.real_name ?? null,
          delegate_one: prev?.delegate_one ?? '',
          delegate_two: prev?.delegate_two ?? '',
          delegation: prev?.delegation ?? '',
          color: prev?.color ?? TEAM_PALETTE[idx % TEAM_PALETTE.length],
        };
      }),
    );

    if (matchesData.length > 0) {
      await this.db.insert(
        'matches',
        matchesData.map((m) => ({
          tournament_id: tournamentId,
          day_number: Number(m.dayNumber),
          order_in_day: Number(m.orderInDay),
          global_order: Number(m.globalOrder),
          scheduled_time: m.scheduledTime,
          home_slot: Number(m.homeSlot),
          away_slot: Number(m.awaySlot),
          status: 'scheduled',
          notes: '',
        })),
      );
    }

    return this.getTournamentDetail(tournamentId);
  }

  async applySchedule(tournamentId: number, dto: ApplyScheduleDto) {
    const [tournament] = await this.db.select('tournaments', {
      id: tournamentId,
    });
    if (!tournament) {
      throw new NotFoundException(`Campeonato #${tournamentId} no encontrado`);
    }

    const matches = await this.db.select(
      'matches',
      { tournament_id: tournamentId },
      'global_order.asc',
    );
    if (matches.length === 0) {
      throw new BadRequestException(
        'Primero debes seleccionar un fixture oficial antes de programar días y horarios.',
      );
    }

    const sortedDays = [...dto.days].sort((a, b) => a.dayNumber - b.dayNumber);
    const totalAssigned = sortedDays.reduce(
      (sum, d) => sum + Number(d.matchCount),
      0,
    );
    if (totalAssigned !== matches.length) {
      throw new BadRequestException(
        `La suma de partidos por día (${totalAssigned}) debe ser igual al total de partidos del fixture oficial (${matches.length}).`,
      );
    }

    // Validate time ranges before mutating any rows
    const perDayTimes: string[][] = sortedDays.map((d, idx) => {
      const start = (d.startTime || '').trim();
      const end = (d.endTime || '').trim();
      if (start && end && d.matchCount > 0) {
        return computePunctualSchedule(start, end, d.matchCount);
      }
      if ((start && !end) || (!start && end)) {
        throw new BadRequestException(
          `En ${d.label || `Día ${idx + 1}`}, ingresa tanto hora de inicio como hora de fin, o deja ambas vacías para horarios manuales.`,
        );
      }
      return [];
    });

    await this.db.delete('tournament_days', { tournament_id: tournamentId });
    await this.db.insert(
      'tournament_days',
      sortedDays.map((d, idx) => ({
        tournament_id: tournamentId,
        day_number: idx + 1,
        label: (d.label || '').trim() || `Día ${idx + 1}`,
        event_date: d.eventDate ? d.eventDate.trim() : null,
        start_time: (d.startTime || '').trim() || '00:00',
        end_time: (d.endTime || '').trim() || '23:59',
        match_count: Number(d.matchCount),
      })),
    );

    await this.db.update(
      'tournaments',
      { id: tournamentId },
      {
        days_count: sortedDays.length,
        updated_at: new Date().toISOString(),
      },
    );

    let cursor = 0;
    for (let dayIdx = 0; dayIdx < sortedDays.length; dayIdx++) {
      const dayNum = dayIdx + 1;
      const count = Number(sortedDays[dayIdx].matchCount);
      const times = perDayTimes[dayIdx];
      for (let i = 0; i < count; i++) {
        const match = matches[cursor++];
        if (!match) break;
        await this.db.update(
          'matches',
          { id: match.id, tournament_id: tournamentId },
          {
            day_number: dayNum,
            order_in_day: i + 1,
            scheduled_time: times[i] ?? '',
          },
        );
      }
    }

    return this.getTournamentDetail(tournamentId);
  }

  private async ensureDayRow(
    tournamentId: number,
    dayNumber: number,
    opts?: {
      label?: string;
      eventDate?: string | null;
      startTime?: string;
      endTime?: string;
      matchCount?: number;
    },
  ) {
    const [existing] = await this.db.select('tournament_days', {
      tournament_id: tournamentId,
      day_number: dayNumber,
    });

    if (existing) {
      const patch: Record<string, any> = {};
      if (opts?.label !== undefined && opts.label.trim()) {
        patch.label = opts.label.trim();
      }
      if (opts?.eventDate !== undefined) {
        patch.event_date = opts.eventDate ? opts.eventDate.trim() : null;
      }
      if (opts?.startTime !== undefined) {
        patch.start_time = opts.startTime.trim() || '00:00';
      }
      if (opts?.endTime !== undefined) {
        patch.end_time = opts.endTime.trim() || '23:59';
      }
      if (opts?.matchCount !== undefined) {
        patch.match_count = opts.matchCount;
      }
      if (Object.keys(patch).length > 0) {
        await this.db.update(
          'tournament_days',
          { id: existing.id, tournament_id: tournamentId },
          patch,
        );
      }
    } else {
      await this.db.insert('tournament_days', {
        tournament_id: tournamentId,
        day_number: dayNumber,
        label: opts?.label?.trim() || `Día ${dayNumber}`,
        event_date: opts?.eventDate ? opts.eventDate.trim() : null,
        start_time: opts?.startTime?.trim() || '00:00',
        end_time: opts?.endTime?.trim() || '23:59',
        match_count: opts?.matchCount ?? 0,
      });
    }
  }

  private async resequenceTournamentMatches(tournamentId: number) {
    const allMatches = await this.db.select(
      'matches',
      { tournament_id: tournamentId },
      'day_number.asc,order_in_day.asc,id.asc',
    );

    const perDayCounter = new Map<number, number>();
    let globalOrder = 1;
    let maxDay = 1;

    for (const m of allMatches) {
      const d = Number(m.day_number);
      if (d > maxDay) maxDay = d;
      const nextInDay = (perDayCounter.get(d) ?? 0) + 1;
      perDayCounter.set(d, nextInDay);

      if (
        Number(m.order_in_day) !== nextInDay ||
        Number(m.global_order) !== globalOrder
      ) {
        await this.db.update(
          'matches',
          { id: m.id, tournament_id: tournamentId },
          { order_in_day: nextInDay, global_order: globalOrder },
        );
      }
      globalOrder++;
    }

    const days = await this.db.select(
      'tournament_days',
      { tournament_id: tournamentId },
      'day_number.asc',
    );
    for (const day of days) {
      const dNum = Number(day.day_number);
      if (dNum > maxDay) maxDay = dNum;
      const cnt = perDayCounter.get(dNum) ?? 0;
      if (Number(day.match_count) !== cnt) {
        await this.db.update(
          'tournament_days',
          { id: day.id, tournament_id: tournamentId },
          { match_count: cnt },
        );
      }
    }

    await this.db.update(
      'tournaments',
      { id: tournamentId },
      { days_count: maxDay, updated_at: new Date().toISOString() },
    );
  }

  private assertPreviousDayCompleted(
    existingMatches: any[],
    dayNumber: number,
  ) {
    if (dayNumber <= 1) return;
    const prevDay = dayNumber - 1;
    const prevMatches = existingMatches.filter(
      (m) => Number(m.day_number) === prevDay,
    );
    if (prevMatches.length === 0) {
      throw new BadRequestException(
        `Primero debes armar y finalizar los partidos del Día ${prevDay} antes de crear el fixture del Día ${dayNumber}.`,
      );
    }
    const unfinished = prevMatches.filter(
      (m) => m.status !== 'played' && m.status !== 'suspended',
    ).length;
    if (unfinished > 0) {
      throw new BadRequestException(
        `No puedes crear el fixture del Día ${dayNumber} mientras queden ${unfinished} partido(s) sin finalizar en el Día ${prevDay}.`,
      );
    }
  }

  async addManualMatch(
    tournamentId: number,
    dayNumber: number,
    dto: AddManualMatchDto,
  ) {
    if (dayNumber < 1 || dayNumber > 14) {
      throw new BadRequestException('El número de día debe estar entre 1 y 14.');
    }
    const [tournament] = await this.db.select('tournaments', {
      id: tournamentId,
    });
    if (!tournament) {
      throw new NotFoundException(`Campeonato #${tournamentId} no encontrado`);
    }

    const teamCount = Number(tournament.team_count);
    if (
      dto.homeSlot < 1 ||
      dto.homeSlot > teamCount ||
      dto.awaySlot < 1 ||
      dto.awaySlot > teamCount
    ) {
      throw new BadRequestException(
        `Los equipos deben estar entre 1 y ${teamCount}.`,
      );
    }
    if (dto.homeSlot === dto.awaySlot) {
      throw new BadRequestException(
        'Un equipo no puede jugar contra sí mismo.',
      );
    }

    const existingMatches = await this.db.select(
      'matches',
      { tournament_id: tournamentId },
      'day_number.asc,order_in_day.asc',
    );
    this.assertPreviousDayCompleted(existingMatches, dayNumber);

    const reqA = Math.min(dto.homeSlot, dto.awaySlot);
    const reqB = Math.max(dto.homeSlot, dto.awaySlot);
    const duplicate = existingMatches.find((m) => {
      const a = Math.min(Number(m.home_slot), Number(m.away_slot));
      const b = Math.max(Number(m.home_slot), Number(m.away_slot));
      return a === reqA && b === reqB;
    });
    if (duplicate) {
      throw new BadRequestException(
        `Estos dos equipos ya tienen un partido programado (Día ${duplicate.day_number}).`,
      );
    }

    await this.ensureDayRow(tournamentId, dayNumber, {
      label: dto.label,
      eventDate: dto.eventDate,
    });

    const dayMatches = existingMatches.filter(
      (m) => Number(m.day_number) === dayNumber,
    );
    const nextOrderInDay = dayMatches.length + 1;
    const nextGlobalOrder = existingMatches.length + 1;

    await this.db.insert('matches', {
      tournament_id: tournamentId,
      day_number: dayNumber,
      order_in_day: nextOrderInDay,
      global_order: nextGlobalOrder,
      scheduled_time: (dto.scheduledTime || '').trim(),
      home_slot: dto.homeSlot,
      away_slot: dto.awaySlot,
      status: 'scheduled',
      notes: (dto.notes || '').trim(),
    });

    await this.resequenceTournamentMatches(tournamentId);
    return this.getTournamentDetail(tournamentId);
  }

  async drawDayMatches(
    tournamentId: number,
    dayNumber: number,
    dto: DrawDayMatchesDto,
  ) {
    if (dayNumber < 1 || dayNumber > 14) {
      throw new BadRequestException('El número de día debe estar entre 1 y 14.');
    }
    const [tournament] = await this.db.select('tournaments', {
      id: tournamentId,
    });
    if (!tournament) {
      throw new NotFoundException(`Campeonato #${tournamentId} no encontrado`);
    }

    const teamCount = Number(tournament.team_count);
    const existingMatches = await this.db.select(
      'matches',
      { tournament_id: tournamentId },
      'day_number.asc,order_in_day.asc',
    );
    this.assertPreviousDayCompleted(existingMatches, dayNumber);

    const targetDayMatches = existingMatches.filter(
      (m) => Number(m.day_number) === dayNumber,
    );
    const hasStarted = targetDayMatches.some((m) => m.status !== 'scheduled');
    if (hasStarted) {
      throw new BadRequestException(
        `El Día ${dayNumber} ya tiene partidos en curso o finalizados. Edítalos o elimínalos manualmente antes de volver a sortear.`,
      );
    }

    const start = (dto.startTime || '').trim();
    const end = (dto.endTime || '').trim();
    if ((start && !end) || (!start && end)) {
      throw new BadRequestException(
        'Ingresa tanto hora de inicio como hora de fin, o deja ambas vacías para horarios manuales.',
      );
    }

    const otherDayMatches = existingMatches.filter(
      (m) => Number(m.day_number) !== dayNumber,
    );
    const usedPairKeys = new Set<string>();
    const firstOfDayUsedTeams = new Set<number>();
    for (const m of otherDayMatches) {
      const a = Math.min(Number(m.home_slot), Number(m.away_slot));
      const b = Math.max(Number(m.home_slot), Number(m.away_slot));
      usedPairKeys.add(`${a}-${b}`);
      if (Number(m.order_in_day) === 1 && Number(m.day_number) > 0) {
        firstOfDayUsedTeams.add(Number(m.home_slot));
        firstOfDayUsedTeams.add(Number(m.away_slot));
      }
    }

    const drawn = generateDayDraw(
      teamCount,
      usedPairKeys,
      dto.matchCount,
      firstOfDayUsedTeams,
    );
    const times =
      start && end ? computePunctualSchedule(start, end, drawn.length) : [];

    // Replace unstarted matches of this day
    if (targetDayMatches.length > 0) {
      await this.db.delete('matches', {
        tournament_id: tournamentId,
        day_number: dayNumber,
      });
    }

    await this.ensureDayRow(tournamentId, dayNumber, {
      label: dto.label,
      eventDate: dto.eventDate,
      startTime: start || '00:00',
      endTime: end || '23:59',
      matchCount: drawn.length,
    });

    await this.db.insert(
      'matches',
      drawn.map((p, idx) => ({
        tournament_id: tournamentId,
        day_number: dayNumber,
        order_in_day: idx + 1,
        global_order: idx + 1,
        scheduled_time: times[idx] ?? '',
        home_slot: p.home,
        away_slot: p.away,
        status: 'scheduled',
        notes: '',
      })),
    );

    await this.resequenceTournamentMatches(tournamentId);
    return this.getTournamentDetail(tournamentId);
  }

  async clearDayMatches(tournamentId: number, dayNumber: number) {
    const [tournament] = await this.db.select('tournaments', {
      id: tournamentId,
    });
    if (!tournament) {
      throw new NotFoundException(`Campeonato #${tournamentId} no encontrado`);
    }

    await this.db.delete('matches', {
      tournament_id: tournamentId,
      day_number: dayNumber,
    });
    await this.resequenceTournamentMatches(tournamentId);
    return this.getTournamentDetail(tournamentId);
  }

  async deleteMatch(tournamentId: number, matchId: number) {
    const deleted = await this.db.delete('matches', {
      id: matchId,
      tournament_id: tournamentId,
    });
    if (deleted.length === 0) {
      throw new NotFoundException(`Partido #${matchId} no encontrado`);
    }
    await this.resequenceTournamentMatches(tournamentId);
    return this.getTournamentDetail(tournamentId);
  }

  async updateTeams(id: number, dto: UpdateTeamsDto) {
    const [tournament] = await this.db.select('tournaments', { id });
    if (!tournament) {
      throw new NotFoundException(`Campeonato #${id} no encontrado`);
    }

    for (const team of dto.teams) {
      const payload: Record<string, any> = {};
      if (team.realName !== undefined) {
        const trimmed = (team.realName || '').trim();
        payload.real_name = trimmed.length > 0 ? trimmed : null;
      }
      if (team.delegateOne !== undefined) {
        payload.delegate_one = team.delegateOne.trim();
      }
      if (team.delegateTwo !== undefined) {
        payload.delegate_two = team.delegateTwo.trim();
      }
      if (team.delegation !== undefined) {
        payload.delegation = team.delegation.trim();
      }
      if (team.color !== undefined) {
        payload.color = team.color;
      }
      if (Object.keys(payload).length > 0) {
        await this.db.update(
          'team_slots',
          { tournament_id: id, slot_number: team.slotNumber },
          payload,
        );
      }
    }

    return this.getTournamentDetail(id);
  }

  async updateMatchScore(
    tournamentId: number,
    matchId: number,
    dto: UpdateMatchScoreDto,
  ) {
    const [match] = await this.db.select('matches', {
      id: matchId,
      tournament_id: tournamentId,
    });
    if (!match) {
      throw new NotFoundException(`Partido #${matchId} no encontrado`);
    }

    let homeScore =
      dto.homeScore !== undefined ? dto.homeScore : match.home_score;
    let awayScore =
      dto.awayScore !== undefined ? dto.awayScore : match.away_score;

    let status: string = dto.status || match.status;

    let homeYellowCards =
      dto.homeYellowCards !== undefined
        ? dto.homeYellowCards
        : Number(match.home_yellow_cards ?? 0);
    let awayYellowCards =
      dto.awayYellowCards !== undefined
        ? dto.awayYellowCards
        : Number(match.away_yellow_cards ?? 0);
    let homeRedCards =
      dto.homeRedCards !== undefined
        ? dto.homeRedCards
        : Number(match.home_red_cards ?? 0);
    let awayRedCards =
      dto.awayRedCards !== undefined
        ? dto.awayRedCards
        : Number(match.away_red_cards ?? 0);

    if (status === 'scheduled') {
      if (homeScore !== null && awayScore !== null && !dto.status) {
        status = 'played';
      } else if (dto.status === 'scheduled') {
        homeScore = null;
        awayScore = null;
        homeYellowCards = 0;
        awayYellowCards = 0;
        homeRedCards = 0;
        awayRedCards = 0;
      }
    } else if (status === 'suspended') {
      homeScore = null;
      awayScore = null;
    } else if (
      status === 'first_half' ||
      status === 'halftime' ||
      status === 'second_half' ||
      status === 'played'
    ) {
      if (homeScore === null && awayScore === null) {
        homeScore = 0;
        awayScore = 0;
      } else if (homeScore === null || awayScore === null) {
        throw new BadRequestException(
          'Debes ingresar ambos marcadores (local y visitante).',
        );
      }
    }

    const updatePayload: Record<string, any> = {
      home_score: homeScore,
      away_score: awayScore,
      home_yellow_cards: Math.max(0, Number(homeYellowCards) || 0),
      away_yellow_cards: Math.max(0, Number(awayYellowCards) || 0),
      home_red_cards: Math.max(0, Number(homeRedCards) || 0),
      away_red_cards: Math.max(0, Number(awayRedCards) || 0),
      status,
      notes: dto.notes !== undefined ? dto.notes.trim() : match.notes,
    };

    if (dto.dayNumber !== undefined) {
      updatePayload.day_number = dto.dayNumber;
    }
    if (dto.scheduledTime !== undefined) {
      updatePayload.scheduled_time = dto.scheduledTime.trim();
    }

    await this.db.update(
      'matches',
      { id: matchId, tournament_id: tournamentId },
      updatePayload,
    );

    return this.getTournamentDetail(tournamentId);
  }

  async deleteTournament(id: number) {
    const deleted = await this.db.delete('tournaments', { id });
    if (deleted.length === 0) {
      throw new NotFoundException(`Campeonato #${id} no encontrado`);
    }
    return { deleted: true, id };
  }

  private computeStandings(
    tournament: any,
    teamSlots: any[],
    matches: any[],
  ): StandingRow[] {
    const winPts = Number(tournament.win_points ?? 3);
    const drawPts = Number(tournament.draw_points ?? 1);
    const lossPts = Number(tournament.loss_points ?? 0);

    const map = new Map<number, StandingRow>();
    for (const slot of teamSlots) {
      const slotNumber = Number(slot.slot_number);
      map.set(slotNumber, {
        slotNumber,
        placeholderName: slot.placeholder_name,
        realName: slot.real_name || null,
        delegateOne: slot.delegate_one || '',
        delegateTwo: slot.delegate_two || '',
        displayName: slot.real_name || slot.placeholder_name,
        color: slot.color || '#10b981',
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        suspended: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        goalDiff: 0,
        yellowCards: 0,
        redCards: 0,
        points: 0,
      });
    }

    for (const m of matches) {
      if (m.status === 'suspended') {
        const home = map.get(Number(m.home_slot));
        const away = map.get(Number(m.away_slot));
        if (!home || !away) continue;
        home.played++;
        away.played++;
        home.suspended++;
        away.suspended++;
        home.yellowCards += Number(m.home_yellow_cards ?? 0);
        away.yellowCards += Number(m.away_yellow_cards ?? 0);
        home.redCards += Number(m.home_red_cards ?? 0);
        away.redCards += Number(m.away_red_cards ?? 0);
        continue;
      }

      if (
        m.status !== 'played' ||
        m.home_score === null ||
        m.away_score === null
      ) {
        continue;
      }
      const home = map.get(Number(m.home_slot));
      const away = map.get(Number(m.away_slot));
      if (!home || !away) continue;

      const hs = Number(m.home_score);
      const as = Number(m.away_score);

      home.played++;
      away.played++;
      home.goalsFor += hs;
      home.goalsAgainst += as;
      away.goalsFor += as;
      away.goalsAgainst += hs;
      home.yellowCards += Number(m.home_yellow_cards ?? 0);
      away.yellowCards += Number(m.away_yellow_cards ?? 0);
      home.redCards += Number(m.home_red_cards ?? 0);
      away.redCards += Number(m.away_red_cards ?? 0);

      if (hs > as) {
        home.won++;
        home.points += winPts;
        away.lost++;
        away.points += lossPts;
      } else if (hs < as) {
        away.won++;
        away.points += winPts;
        home.lost++;
        home.points += lossPts;
      } else {
        home.drawn++;
        away.drawn++;
        home.points += drawPts;
        away.points += drawPts;
      }

      home.goalDiff = home.goalsFor - home.goalsAgainst;
      away.goalDiff = away.goalsFor - away.goalsAgainst;
    }

    return Array.from(map.values()).sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.goalDiff !== a.goalDiff) return b.goalDiff - a.goalDiff;
      if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
      if (a.redCards !== b.redCards) return a.redCards - b.redCards;
      if (a.yellowCards !== b.yellowCards) return a.yellowCards - b.yellowCards;
      return a.slotNumber - b.slotNumber;
    });
  }

  private computeAuditFromGenerated(
    teamCount: number,
    days: Array<{ dayNumber: number; matchCount: number }>,
    matches: Array<{
      dayNumber: number;
      orderInDay: number;
      homeSlot: number;
      awaySlot: number;
    }>,
  ): FixtureAudit {
    return this.computeAuditFromSaved(
      teamCount,
      days.map((d) => ({ day_number: d.dayNumber, match_count: d.matchCount })),
      matches.map((m) => ({
        day_number: m.dayNumber,
        order_in_day: m.orderInDay,
        home_slot: m.homeSlot,
        away_slot: m.awaySlot,
      })),
    );
  }

  private computeAuditFromSaved(
    teamCount: number,
    days: any[],
    matches: any[],
  ): FixtureAudit {
    const activeDays = days
      .filter((d) => Number(d.match_count) > 0)
      .map((d) => Number(d.day_number));

    const firstOfDayDays: Record<number, number[]> = {};
    const matchesPerDay: Record<number, Record<number, number>> = {};
    const lastDay: Record<number, number> = {};
    const lastOrder: Record<number, number> = {};
    const consecutiveByTeam: Record<number, number> = {};
    const minRestByTeam: Record<number, number | null> = {};

    for (let t = 1; t <= teamCount; t++) {
      firstOfDayDays[t] = [];
      matchesPerDay[t] = {};
      for (const d of activeDays) matchesPerDay[t][d] = 0;
      consecutiveByTeam[t] = 0;
      minRestByTeam[t] = null;
    }

    let firstOfDayViolations = 0;
    let consecutiveViolations = 0;
    let sameDayRepeatPairs = 0;
    let twoOrMoreRestPairs = 0;
    let oneMatchRestPairs = 0;

    for (const m of matches) {
      const dayNumber = Number(m.day_number);
      const orderInDay = Number(m.order_in_day);
      for (const t of [Number(m.home_slot), Number(m.away_slot)]) {
        if (!matchesPerDay[t]) continue;
        matchesPerDay[t][dayNumber] = (matchesPerDay[t][dayNumber] || 0) + 1;
        if (orderInDay === 1) {
          firstOfDayDays[t].push(dayNumber);
          if (firstOfDayDays[t].length > 1) firstOfDayViolations++;
        }
        if (lastDay[t] === dayNumber) {
          sameDayRepeatPairs++;
          const rest = orderInDay - lastOrder[t] - 1;
          if (minRestByTeam[t] === null || rest < minRestByTeam[t]!) {
            minRestByTeam[t] = rest;
          }
          if (rest === 0) {
            consecutiveViolations++;
            consecutiveByTeam[t]++;
          } else if (rest === 1) {
            oneMatchRestPairs++;
          } else {
            twoOrMoreRestPairs++;
          }
        }
        lastDay[t] = dayNumber;
        lastOrder[t] = orderInDay;
      }
    }

    const warnings: string[] = [];
    if (activeDays.length * 2 > teamCount) {
      warnings.push(
        `Con ${teamCount} equipos y ${activeDays.length} días activos, algún equipo debe repetir apertura.`,
      );
    }
    if (consecutiveViolations > 0) {
      warnings.push(
        `Se detectaron ${consecutiveViolations} cruces seguidos en el mismo día.`,
      );
    } else if (oneMatchRestPairs > 0) {
      warnings.push(
        `Sin partidos seguidos; ${oneMatchRestPairs} cruce(s) del mismo día tienen 1 partido de descanso.`,
      );
    }

    const perTeam = Array.from({ length: teamCount }, (_, i) => {
      const t = i + 1;
      return {
        slotNumber: t,
        totalMatches: teamCount - 1,
        firstOfDayCount: firstOfDayDays[t].length,
        firstOfDayDays: firstOfDayDays[t],
        consecutiveViolations: consecutiveByTeam[t],
        minSameDayRest: minRestByTeam[t],
        matchesPerDay: matchesPerDay[t],
      };
    });

    return {
      totalMatches: matches.length,
      firstOfDayViolations,
      consecutiveViolations,
      sameDayRepeatPairs,
      twoOrMoreRestPairs,
      oneMatchRestPairs,
      twoOrMoreRestPct:
        sameDayRepeatPairs === 0
          ? 100
          : Math.round((twoOrMoreRestPairs / sameDayRepeatPairs) * 100),
      warnings,
      perTeam,
    };
  }
}
