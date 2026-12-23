import { BadRequestException } from '@nestjs/common';

export interface DayConfigInput {
  dayNumber: number;
  label: string;
  eventDate?: string | null;
  startTime: string; // HH:MM
  endTime: string; // HH:MM (target end of the last match)
  matchCount: number;
}

export interface GeneratedMatch {
  dayNumber: number;
  orderInDay: number;
  globalOrder: number;
  scheduledTime: string;
  homeSlot: number;
  awaySlot: number;
}

export interface TeamRestStat {
  slotNumber: number;
  totalMatches: number;
  firstOfDayCount: number;
  firstOfDayDays: number[];
  consecutiveViolations: number;
  minSameDayRest: number | null; // null if team never plays >1 match on any single day
  matchesPerDay: Record<number, number>;
}

export interface FixtureAudit {
  totalMatches: number;
  firstOfDayViolations: number;
  consecutiveViolations: number;
  sameDayRepeatPairs: number;
  twoOrMoreRestPairs: number;
  oneMatchRestPairs: number;
  twoOrMoreRestPct: number;
  warnings: string[];
  perTeam: TeamRestStat[];
}

export interface FixtureGenerationResult {
  matches: GeneratedMatch[];
  audit: FixtureAudit;
}

interface SlotInfo {
  globalIndex: number;
  dayNumber: number;
  orderInDay: number; // 1-based
  scheduledTime: string;
  isFirstOfDay: boolean;
  isLastOfDay: boolean;
}

interface Pair {
  home: number;
  away: number;
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = /^([0-2]\d):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) {
    throw new BadRequestException(
      `Formato de hora inválido: "${hhmm}". Usa HH:MM (por ejemplo 09:00).`,
    );
  }
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23) {
    throw new BadRequestException(`Hora fuera de rango: "${hhmm}".`);
  }
  return h * 60 + m;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Distributes totalMatches evenly across daysCount (first remainder days get +1).
 */
export function distributeMatchesAcrossDays(
  totalMatches: number,
  daysCount: number,
): number[] {
  const base = Math.floor(totalMatches / daysCount);
  const rem = totalMatches % daysCount;
  return Array.from({ length: daysCount }, (_, i) => base + (i < rem ? 1 : 0));
}

/**
 * Divides [startTime, endTime] into `matchCount` punctual start times
 * so the first match starts at `startTime` and the last match finishes around `endTime`,
 * snapping start times to clean punctual intervals (e.g., 10:00, 11:00, 12:30, :15, :45).
 */
export function computePunctualSchedule(
  startTime: string,
  endTime: string,
  matchCount: number,
): string[] {
  if (matchCount <= 0) return [];
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);

  if (endMin <= startMin) {
    throw new BadRequestException(
      `La hora de finalización (${endTime}) debe ser posterior a la hora de inicio (${startTime}).`,
    );
  }

  if (matchCount === 1) {
    return [formatMinutesToTime(startMin)];
  }

  const windowMin = endMin - startMin;
  const rawStep = windowMin / matchCount;

  // Pick a clean punctual snapping grid based on available space per match
  let grid = 15;
  if (rawStep % 30 === 0) {
    grid = 30;
  } else if (rawStep % 15 === 0) {
    grid = 15;
  } else if (rawStep % 10 === 0) {
    grid = 10;
  } else if (rawStep >= 45) {
    grid = 15;
  } else if (rawStep >= 20) {
    grid = 10;
  } else if (rawStep >= 10) {
    grid = 5;
  } else {
    grid = 1;
  }

  const times: number[] = [startMin];
  for (let i = 1; i < matchCount; i++) {
    const raw = startMin + i * rawStep;
    let snapped = Math.round(raw / grid) * grid;

    // Prefer exact :00 or :30 if within 5 minutes of the raw time and grid === 15
    if (grid === 15) {
      const nearest30 = Math.round(raw / 30) * 30;
      if (Math.abs(nearest30 - raw) <= 5) {
        snapped = nearest30;
      }
    }

    // Ensure strictly increasing and room before endMin
    const minAllowed = times[i - 1] + Math.max(grid, 5);
    if (snapped < minAllowed) {
      snapped = times[i - 1] + Math.max(Math.floor(rawStep), 5);
    }
    const maxAllowed = endMin - Math.max(5, Math.floor(rawStep * 0.5));
    if (snapped > maxAllowed && i === matchCount - 1) {
      snapped = Math.max(times[i - 1] + 5, Math.floor(maxAllowed / grid) * grid);
    }
    times.push(snapped);
  }

  return times.map(formatMinutesToTime);
}

function buildAllRoundRobinPairs(teamCount: number): Pair[] {
  const pairs: Pair[] = [];
  for (let i = 1; i <= teamCount; i++) {
    for (let j = i + 1; j <= teamCount; j++) {
      pairs.push({ home: i, away: j });
    }
  }
  return pairs;
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function evaluateSchedule(
  assignment: Pair[],
  slots: SlotInfo[],
  teamCount: number,
  activeDays: number[],
): number {
  const firstOfDayCount = new Int32Array(teamCount + 1);
  const lastDay = new Int32Array(teamCount + 1);
  const lastOrderInDay = new Int32Array(teamCount + 1);
  const lastWasLastOfPrevDay = new Int32Array(teamCount + 1);
  const dayCounts = new Map<number, Int32Array>();
  for (const d of activeDays) {
    dayCounts.set(d, new Int32Array(teamCount + 1));
  }

  let cost = 0;

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const pair = assignment[i];
    const teams = [pair.home, pair.away];

    for (const t of teams) {
      // Constraint 1: Each team plays first match of a day at most once
      if (slot.isFirstOfDay) {
        firstOfDayCount[t]++;
        if (firstOfDayCount[t] > 1) {
          cost += 120_000 * (firstOfDayCount[t] - 1);
        }
        // Soft: avoid last match of previous day -> first match of next day
        if (lastWasLastOfPrevDay[t] === slot.dayNumber - 1) {
          cost += 10;
        }
      }

      // Constraints 2 & 3: Same-day rest
      if (lastDay[t] === slot.dayNumber) {
        const rest = slot.orderInDay - lastOrderInDay[t] - 1;
        if (rest === 0) {
          // Hard constraint: no back-to-back matches!
          cost += 60_000;
        } else if (rest === 1) {
          // Soft/target constraint: prefer at least 2 matches of rest
          cost += 250;
        }
      }

      lastDay[t] = slot.dayNumber;
      lastOrderInDay[t] = slot.orderInDay;
      if (slot.isLastOfDay) {
        lastWasLastOfPrevDay[t] = slot.dayNumber;
      }

      dayCounts.get(slot.dayNumber)![t]++;
    }
  }

  // Balance matches per team across days
  const totalMatchesPerTeam = teamCount - 1;
  const idealPerDay = totalMatchesPerTeam / Math.max(1, activeDays.length);
  for (const d of activeDays) {
    const counts = dayCounts.get(d)!;
    for (let t = 1; t <= teamCount; t++) {
      const diff = counts[t] - idealPerDay;
      cost += Math.round(diff * diff * 12);
    }
  }

  return cost;
}

function buildAudit(
  assignment: Pair[],
  slots: SlotInfo[],
  teamCount: number,
  activeDays: number[],
): FixtureAudit {
  const firstOfDayDays: Record<number, number[]> = {};
  const matchesPerDay: Record<number, Record<number, number>> = {};
  const lastDay: Record<number, number> = {};
  const lastOrder: Record<number, number> = {};
  const consecutiveByTeam: Record<number, number> = {};
  const minRestByTeam: Record<number, number | null> = {};

  for (let t = 1; t <= teamCount; t++) {
    firstOfDayDays[t] = [];
    matchesPerDay[t] = {};
    for (const d of activeDays) {
      matchesPerDay[t][d] = 0;
    }
    consecutiveByTeam[t] = 0;
    minRestByTeam[t] = null;
  }

  let firstOfDayViolations = 0;
  let consecutiveViolations = 0;
  let sameDayRepeatPairs = 0;
  let twoOrMoreRestPairs = 0;
  let oneMatchRestPairs = 0;

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const pair = assignment[i];

    for (const t of [pair.home, pair.away]) {
      matchesPerDay[t][slot.dayNumber] =
        (matchesPerDay[t][slot.dayNumber] || 0) + 1;

      if (slot.isFirstOfDay) {
        firstOfDayDays[t].push(slot.dayNumber);
        if (firstOfDayDays[t].length > 1) {
          firstOfDayViolations++;
        }
      }

      if (lastDay[t] === slot.dayNumber) {
        sameDayRepeatPairs++;
        const rest = slot.orderInDay - lastOrder[t] - 1;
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

      lastDay[t] = slot.dayNumber;
      lastOrder[t] = slot.orderInDay;
    }
  }

  const warnings: string[] = [];
  if (activeDays.length * 2 > teamCount) {
    warnings.push(
      `Con ${teamCount} equipos y ${activeDays.length} días con partidos, se necesitan ${activeDays.length * 2} cupos de primer partido del día, por lo que es matemáticamente inevitable que algún equipo repita apertura.`,
    );
  }
  if (consecutiveViolations > 0) {
    warnings.push(
      `Con la distribución actual de partidos por día, quedaron ${consecutiveViolations} cruces seguidos inevitables. Prueba equilibrar los partidos entre días.`,
    );
  } else if (oneMatchRestPairs > 0) {
    warnings.push(
      `Se evitaron todos los partidos seguidos; ${oneMatchRestPairs} cruce(s) en el mismo día tienen 1 partido de descanso por la densidad de partidos de la jornada.`,
    );
  }

  const perTeam: TeamRestStat[] = [];
  for (let t = 1; t <= teamCount; t++) {
    perTeam.push({
      slotNumber: t,
      totalMatches: teamCount - 1,
      firstOfDayCount: firstOfDayDays[t].length,
      firstOfDayDays: firstOfDayDays[t],
      consecutiveViolations: consecutiveByTeam[t],
      minSameDayRest: minRestByTeam[t],
      matchesPerDay: matchesPerDay[t],
    });
  }

  const twoOrMoreRestPct =
    sameDayRepeatPairs === 0
      ? 100
      : Math.round((twoOrMoreRestPairs / sameDayRepeatPairs) * 100);

  return {
    totalMatches: slots.length,
    firstOfDayViolations,
    consecutiveViolations,
    sameDayRepeatPairs,
    twoOrMoreRestPairs,
    oneMatchRestPairs,
    twoOrMoreRestPct,
    warnings,
    perTeam,
  };
}

export function generateTournamentFixture(
  teamCount: number,
  days: DayConfigInput[],
): FixtureGenerationResult {
  if (teamCount < 2 || teamCount > 24) {
    throw new BadRequestException(
      'La cantidad de equipos debe estar entre 2 y 24.',
    );
  }
  if (!days || days.length < 1) {
    throw new BadRequestException('Debe existir al menos 1 día de campeonato.');
  }

  const expectedMatches = (teamCount * (teamCount - 1)) / 2;
  const configuredTotal = days.reduce((sum, d) => sum + d.matchCount, 0);

  if (configuredTotal !== expectedMatches) {
    throw new BadRequestException(
      `La suma de partidos por día (${configuredTotal}) debe coincidir con el total del todos contra todos para ${teamCount} equipos (${expectedMatches} partidos).`,
    );
  }

  // Build ordered slots with punctual start times
  const sortedDays = [...days].sort((a, b) => a.dayNumber - b.dayNumber);
  const slots: SlotInfo[] = [];
  const activeDays: number[] = [];

  for (const day of sortedDays) {
    if (day.matchCount <= 0) continue;
    activeDays.push(day.dayNumber);
    const times = computePunctualSchedule(
      day.startTime,
      day.endTime,
      day.matchCount,
    );
    for (let i = 0; i < day.matchCount; i++) {
      slots.push({
        globalIndex: slots.length,
        dayNumber: day.dayNumber,
        orderInDay: i + 1,
        scheduledTime: times[i],
        isFirstOfDay: i === 0,
        isLastOfDay: i === day.matchCount - 1,
      });
    }
  }

  const allPairs = buildAllRoundRobinPairs(teamCount);

  // Multi-start greedy construction + 2-opt local swap refinement
  let bestAssignment: Pair[] = [];
  let bestCost = Number.POSITIVE_INFINITY;

  const restarts = 35;
  for (let attempt = 0; attempt < restarts; attempt++) {
    const remaining = shuffleInPlace([...allPairs]);
    const current: Pair[] = [];
    const firstOfDayUsed = new Int32Array(teamCount + 1);
    const lastDay = new Int32Array(teamCount + 1);
    const lastOrder = new Int32Array(teamCount + 1);
    const matchesInDay = new Map<number, Int32Array>();
    for (const d of activeDays) {
      matchesInDay.set(d, new Int32Array(teamCount + 1));
    }

    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s];
      let bestIdx = 0;
      let bestScore = Number.POSITIVE_INFINITY;

      for (let idx = 0; idx < remaining.length; idx++) {
        const p = remaining[idx];
        let score = Math.random() * 4;

        for (const t of [p.home, p.away]) {
          if (slot.isFirstOfDay && firstOfDayUsed[t] > 0) {
            score += 120_000 * firstOfDayUsed[t];
          }
          if (lastDay[t] === slot.dayNumber) {
            const rest = slot.orderInDay - lastOrder[t] - 1;
            if (rest === 0) score += 60_000;
            else if (rest === 1) score += 300;
          }
          score += matchesInDay.get(slot.dayNumber)![t] * 25;
        }

        if (score < bestScore) {
          bestScore = score;
          bestIdx = idx;
        }
      }

      const chosen = remaining.splice(bestIdx, 1)[0];
      // Randomize home/away presentation order lightly
      const pair =
        Math.random() < 0.5 ? chosen : { home: chosen.away, away: chosen.home };
      current.push(pair);

      for (const t of [pair.home, pair.away]) {
        if (slot.isFirstOfDay) firstOfDayUsed[t]++;
        lastDay[t] = slot.dayNumber;
        lastOrder[t] = slot.orderInDay;
        matchesInDay.get(slot.dayNumber)![t]++;
      }
    }

    const cost = evaluateSchedule(current, slots, teamCount, activeDays);
    if (cost < bestCost) {
      bestCost = cost;
      bestAssignment = current;
      if (bestCost === 0) break;
    }
  }

  // Local 2-opt swap refinement on the best schedule
  if (bestCost > 0 && bestAssignment.length > 2) {
    let improved = true;
    let passes = 0;
    while (improved && passes < 15) {
      improved = false;
      passes++;
      for (let i = 0; i < bestAssignment.length; i++) {
        for (let j = i + 1; j < bestAssignment.length; j++) {
          const tmp = bestAssignment[i];
          bestAssignment[i] = bestAssignment[j];
          bestAssignment[j] = tmp;

          const newCost = evaluateSchedule(
            bestAssignment,
            slots,
            teamCount,
            activeDays,
          );
          if (newCost < bestCost) {
            bestCost = newCost;
            improved = true;
          } else {
            bestAssignment[j] = bestAssignment[i];
            bestAssignment[i] = tmp;
          }
        }
      }
    }
  }

  const matches: GeneratedMatch[] = slots.map((slot, idx) => ({
    dayNumber: slot.dayNumber,
    orderInDay: slot.orderInDay,
    globalOrder: idx + 1,
    scheduledTime: slot.scheduledTime,
    homeSlot: bestAssignment[idx].home,
    awaySlot: bestAssignment[idx].away,
  }));

  const audit = buildAudit(bestAssignment, slots, teamCount, activeDays);

  return { matches, audit };
}

/**
 * Generates all round-robin matches in ONE single ordered list (no day split, no times yet),
 * optimizing so no team plays consecutive matches and maximizing >= 2 matches of rest.
 */
export function generateSingleListFixture(
  teamCount: number,
  daysCount: number,
): FixtureGenerationResult {
  if (teamCount < 2 || teamCount > 24) {
    throw new BadRequestException(
      'La cantidad de equipos debe estar entre 2 y 24.',
    );
  }
  if (daysCount < 1 || daysCount > 14) {
    throw new BadRequestException(
      'La cantidad de días debe estar entre 1 y 14.',
    );
  }

  const allPairs = buildAllRoundRobinPairs(teamCount);
  const total = allPairs.length;

  // Fixed opening matches: 1 vs 2, 3 vs 4, 5 vs 6, ...
  const openingPairs: Pair[] = [];
  const openingKeys = new Set<string>();
  for (let t = 1; t + 1 <= teamCount; t += 2) {
    openingPairs.push({ home: t, away: t + 1 });
    openingKeys.add(`${t}-${t + 1}`);
  }
  const openingCount = openingPairs.length;
  const remainingBasePairs = allPairs.filter(
    (p) => !openingKeys.has(`${p.home}-${p.away}`),
  );

  const evalSingleList = (assignment: Pair[]): number => {
    const lastIdx = new Int32Array(teamCount + 1).fill(-10);
    let cost = 0;
    for (let i = 0; i < assignment.length; i++) {
      const p = assignment[i];
      for (const t of [p.home, p.away]) {
        if (lastIdx[t] >= 0) {
          const rest = i - lastIdx[t] - 1;
          if (rest === 0) cost += 60_000;
          else if (rest === 1) cost += 300;
        }
        lastIdx[t] = i;
      }
    }
    return cost;
  };

  let bestAssignment: Pair[] = [];
  let bestCost = Number.POSITIVE_INFINITY;

  const restarts = 40;
  for (let attempt = 0; attempt < restarts; attempt++) {
    const remaining = shuffleInPlace([...remainingBasePairs]);
    const current: Pair[] = openingPairs.map((p) => ({ ...p }));
    const lastIdx = new Int32Array(teamCount + 1).fill(-10);

    for (let i = 0; i < openingCount; i++) {
      lastIdx[current[i].home] = i;
      lastIdx[current[i].away] = i;
    }

    for (let s = openingCount; s < total; s++) {
      let bestIdx = 0;
      let bestScore = Number.POSITIVE_INFINITY;

      for (let idx = 0; idx < remaining.length; idx++) {
        const p = remaining[idx];
        let score = Math.random() * 4;
        for (const t of [p.home, p.away]) {
          if (lastIdx[t] >= 0) {
            const rest = s - lastIdx[t] - 1;
            if (rest === 0) score += 60_000;
            else if (rest === 1) score += 300;
          } else {
            // Prioritize an odd leftover team (e.g. Equipo 7) so it debuts right after the opening pairs
            score -= 50;
          }
        }
        if (score < bestScore) {
          bestScore = score;
          bestIdx = idx;
        }
      }

      const chosen = remaining.splice(bestIdx, 1)[0];
      const pair =
        Math.random() < 0.5 ? chosen : { home: chosen.away, away: chosen.home };
      current.push(pair);
      lastIdx[pair.home] = s;
      lastIdx[pair.away] = s;
    }

    const cost = evalSingleList(current);
    if (cost < bestCost) {
      bestCost = cost;
      bestAssignment = current;
      if (bestCost === 0) break;
    }
  }

  // 2-opt local swap refinement (only among non-opening matches so 1v2, 3v4, 5v6... stay fixed)
  if (bestCost > 0 && bestAssignment.length > openingCount + 1) {
    let improved = true;
    let passes = 0;
    while (improved && passes < 15) {
      improved = false;
      passes++;
      for (let i = openingCount; i < bestAssignment.length; i++) {
        for (let j = i + 1; j < bestAssignment.length; j++) {
          const tmp = bestAssignment[i];
          bestAssignment[i] = bestAssignment[j];
          bestAssignment[j] = tmp;

          const newCost = evalSingleList(bestAssignment);
          if (newCost < bestCost) {
            bestCost = newCost;
            improved = true;
          } else {
            bestAssignment[j] = bestAssignment[i];
            bestAssignment[i] = tmp;
          }
        }
      }
    }
  }

  // Build audit on the flat sequence
  const lastIdx: Record<number, number> = {};
  const consecutiveByTeam: Record<number, number> = {};
  const minRestByTeam: Record<number, number | null> = {};
  for (let t = 1; t <= teamCount; t++) {
    lastIdx[t] = -1;
    consecutiveByTeam[t] = 0;
    minRestByTeam[t] = null;
  }

  let consecutiveViolations = 0;
  let repeatPairs = 0;
  let twoOrMoreRestPairs = 0;
  let oneMatchRestPairs = 0;

  for (let i = 0; i < bestAssignment.length; i++) {
    const p = bestAssignment[i];
    for (const t of [p.home, p.away]) {
      if (lastIdx[t] >= 0) {
        repeatPairs++;
        const rest = i - lastIdx[t] - 1;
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
      lastIdx[t] = i;
    }
  }

  const perTeam: TeamRestStat[] = Array.from({ length: teamCount }, (_, i) => {
    const t = i + 1;
    return {
      slotNumber: t,
      totalMatches: teamCount - 1,
      firstOfDayCount: 0,
      firstOfDayDays: [],
      consecutiveViolations: consecutiveByTeam[t],
      minSameDayRest: minRestByTeam[t],
      matchesPerDay: {},
    };
  });

  const warnings: string[] = [];
  if (consecutiveViolations > 0) {
    warnings.push(
      `Con ${teamCount} equipos quedaron ${consecutiveViolations} cruces seguidos inevitables.`,
    );
  } else if (oneMatchRestPairs > 0) {
    warnings.push(
      `Sin partidos seguidos; ${oneMatchRestPairs} cruce(s) tienen 1 partido de descanso.`,
    );
  }

  const matches: GeneratedMatch[] = bestAssignment.map((p, idx) => ({
    dayNumber: 0,
    orderInDay: idx + 1,
    globalOrder: idx + 1,
    scheduledTime: '',
    homeSlot: p.home,
    awaySlot: p.away,
  }));

  const audit: FixtureAudit = {
    totalMatches: matches.length,
    firstOfDayViolations: 0,
    consecutiveViolations,
    sameDayRepeatPairs: repeatPairs,
    twoOrMoreRestPairs,
    oneMatchRestPairs,
    twoOrMoreRestPct:
      repeatPairs === 0
        ? 100
        : Math.round((twoOrMoreRestPairs / repeatPairs) * 100),
    warnings,
    perTeam,
  };

  return { matches, audit };
}

/**
 * Draws `matchCount` matches for a single day from the remaining unscheduled
 * round-robin pairings, balancing team workload, avoiding repeat first-of-day
 * starters, avoiding consecutive matches, and maximizing >= 2 matches of rest.
 */
export function generateDayDraw(
  teamCount: number,
  usedPairKeys: Set<string>,
  matchCount: number,
  firstOfDayUsedTeams: Set<number> = new Set(),
): Array<{ home: number; away: number }> {
  const allPairs = buildAllRoundRobinPairs(teamCount);
  const available = allPairs.filter((p) => {
    const a = Math.min(p.home, p.away);
    const b = Math.max(p.home, p.away);
    return !usedPairKeys.has(`${a}-${b}`);
  });

  if (available.length === 0) {
    throw new BadRequestException(
      'Ya están programados todos los cruces posibles de todos contra todos.',
    );
  }
  if (matchCount < 1 || matchCount > available.length) {
    throw new BadRequestException(
      `Solo quedan ${available.length} cruce(s) disponibles por programar.`,
    );
  }

  const maxTargetPerTeam = Math.ceil((2 * matchCount) / teamCount);

  const evalDay = (seq: Pair[]): number => {
    const lastIdx = new Int32Array(teamCount + 1).fill(-10);
    const count = new Int32Array(teamCount + 1);
    let cost = 0;

    if (seq.length > 0) {
      if (firstOfDayUsedTeams.has(seq[0].home)) cost += 5_000;
      if (firstOfDayUsedTeams.has(seq[0].away)) cost += 5_000;
    }

    for (let i = 0; i < seq.length; i++) {
      const p = seq[i];
      for (const t of [p.home, p.away]) {
        count[t]++;
        if (lastIdx[t] >= 0) {
          const rest = i - lastIdx[t] - 1;
          if (rest === 0) cost += 60_000;
          else if (rest === 1) cost += 300;
        }
        lastIdx[t] = i;
      }
    }

    let minC = Number.POSITIVE_INFINITY;
    let maxC = 0;
    for (let t = 1; t <= teamCount; t++) {
      if (count[t] < minC) minC = count[t];
      if (count[t] > maxC) maxC = count[t];
      if (count[t] > maxTargetPerTeam) {
        cost += (count[t] - maxTargetPerTeam) * 2_000;
      }
    }
    if (maxC - minC > 1) {
      cost += (maxC - minC - 1) * 1_500;
    }

    return cost;
  };

  let bestSeq: Pair[] = [];
  let bestCost = Number.POSITIVE_INFINITY;

  const restarts = 60;
  for (let attempt = 0; attempt < restarts; attempt++) {
    const pool = shuffleInPlace([...available]);
    const current: Pair[] = [];
    const lastIdx = new Int32Array(teamCount + 1).fill(-10);
    const count = new Int32Array(teamCount + 1);

    for (let s = 0; s < matchCount; s++) {
      let bestIdx = 0;
      let bestScore = Number.POSITIVE_INFINITY;

      for (let idx = 0; idx < pool.length; idx++) {
        const p = pool[idx];
        let score = Math.random() * 5;

        if (s === 0) {
          if (firstOfDayUsedTeams.has(p.home)) score += 5_000;
          if (firstOfDayUsedTeams.has(p.away)) score += 5_000;
        }

        for (const t of [p.home, p.away]) {
          score += count[t] * 120;
          if (count[t] >= maxTargetPerTeam) score += 2_000;
          if (lastIdx[t] >= 0) {
            const rest = s - lastIdx[t] - 1;
            if (rest === 0) score += 60_000;
            else if (rest === 1) score += 300;
          }
        }

        if (score < bestScore) {
          bestScore = score;
          bestIdx = idx;
        }
      }

      const chosen = pool.splice(bestIdx, 1)[0];
      const pair =
        Math.random() < 0.5 ? chosen : { home: chosen.away, away: chosen.home };
      current.push(pair);
      lastIdx[pair.home] = s;
      lastIdx[pair.away] = s;
      count[pair.home]++;
      count[pair.away]++;
    }

    const cost = evalDay(current);
    if (cost < bestCost) {
      bestCost = cost;
      bestSeq = current;
      if (bestCost === 0) break;
    }
  }

  if (bestCost > 0 && bestSeq.length > 2) {
    let improved = true;
    let passes = 0;
    while (improved && passes < 15) {
      improved = false;
      passes++;
      for (let i = 0; i < bestSeq.length; i++) {
        for (let j = i + 1; j < bestSeq.length; j++) {
          const tmp = bestSeq[i];
          bestSeq[i] = bestSeq[j];
          bestSeq[j] = tmp;
          const newCost = evalDay(bestSeq);
          if (newCost < bestCost) {
            bestCost = newCost;
            improved = true;
          } else {
            bestSeq[j] = bestSeq[i];
            bestSeq[i] = tmp;
          }
        }
      }
    }
  }

  return bestSeq;
}
