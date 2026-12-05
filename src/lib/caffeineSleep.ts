import type { CaffeineEntry, SleepRecord } from '../types';
import { parseHHMM } from './mealPlanner';

const CAFFEINE_HALF_LIFE_HOURS = 5.0;

export interface StreakInfo {
  days: number;
  hours: number;
  minutes: number;
  formatted: string;
}

export interface CaffeineSleepAnalysis {
  todayTotalMg: number;
  lastDoseTime: string | null;
  activeNowMg: number;
  estimatedAt2300Mg: number;
  sleepRiskAlert: string | null;
  sleepScoreAvg3d: number | null;
  sleepScoreCount3d: number;
  latestSleep: SleepRecord | null;
  correlationNote: string;
  dailyRows: {
    date: string;
    caffeineMg: number;
    lastDose: string | null;
    sleepScore: number | null;
    sleepHours: number | null;
  }[];
}

export function computeStreak(
  lastEventIso: string | null | undefined,
  fallbackStartIso: string,
  now: Date = new Date()
): StreakInfo {
  const refIso = lastEventIso || fallbackStartIso;
  const refMs = new Date(refIso).getTime();
  const diffMs = Number.isNaN(refMs) ? 0 : Math.max(0, now.getTime() - refMs);
  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  return {
    days,
    hours,
    minutes,
    formatted: `${String(days).padStart(2, '0')}D ${String(hours).padStart(2, '0')}H ${String(minutes).padStart(2, '0')}M`,
  };
}

export function estimateRemainingCaffeineMg(
  entries: CaffeineEntry[],
  atMinutes: number
): number {
  let total = 0;
  for (const e of entries) {
    const t = parseHHMM(e.time);
    if (atMinutes < t) continue;
    const elapsedHours = (atMinutes - t) / 60;
    total += e.mg * Math.pow(0.5, elapsedHours / CAFFEINE_HALF_LIFE_HOURS);
  }
  return Math.round(total);
}

export function analyzeCaffeineAndSleep(
  caffeineLogs: CaffeineEntry[],
  sleepLogs: SleepRecord[],
  todayISO: string,
  nowMinutes: number
): CaffeineSleepAnalysis {
  const todayCaff = caffeineLogs
    .filter((c) => c.date === todayISO)
    .sort((a, b) => parseHHMM(a.time) - parseHHMM(b.time));

  const todayTotalMg = todayCaff.reduce((s, c) => s + c.mg, 0);
  const lastDoseTime = todayCaff.length > 0 ? todayCaff[todayCaff.length - 1].time : null;
  const activeNowMg = estimateRemainingCaffeineMg(todayCaff, nowMinutes);
  const estimatedAt2300Mg = estimateRemainingCaffeineMg(todayCaff, 23 * 60);

  let sleepRiskAlert: string | null = null;
  if (estimatedAt2300Mg >= 75) {
    sleepRiskAlert = `WARN: ~${estimatedAt2300Mg}MG KOFFEIN UM 23:00 AKTIV // HOHES SCHLAF-RISIKO`;
  } else if (estimatedAt2300Mg >= 40) {
    sleepRiskAlert = `INFO: ~${estimatedAt2300Mg}MG KOFFEIN UM 23:00 // KEIN WEITERES KOFFEIN EMPFOHLEN`;
  }

  const sortedSleep = [...sleepLogs]
    .filter((s) => typeof s.score === 'number' && s.score > 0)
    .sort((a, b) => b.date.localeCompare(a.date));

  const last3 = sortedSleep.slice(0, 3);
  const sleepScoreAvg3d =
    last3.length > 0
      ? Number((last3.reduce((s, r) => s + r.score, 0) / last3.length).toFixed(1))
      : null;

  const latestSleep = sortedSleep[0] || null;

  const dateSet = new Set<string>([todayISO]);
  sleepLogs.forEach((s) => dateSet.add(s.date));
  caffeineLogs.forEach((c) => dateSet.add(c.date));

  const dates = Array.from(dateSet).sort((a, b) => b.localeCompare(a)).slice(0, 7);

  const dailyRows = dates.map((date) => {
    const dayCaff = caffeineLogs
      .filter((c) => c.date === date)
      .sort((a, b) => parseHHMM(a.time) - parseHHMM(b.time));
    const sleep = sleepLogs.find((s) => s.date === date) || null;
    return {
      date,
      caffeineMg: dayCaff.reduce((s, c) => s + c.mg, 0),
      lastDose: dayCaff.length > 0 ? dayCaff[dayCaff.length - 1].time : null,
      sleepScore: sleep ? sleep.score : null,
      sleepHours: sleep ? sleep.hours : null,
    };
  });

  const lateScores: number[] = [];
  const cleanScores: number[] = [];
  for (const row of dailyRows) {
    if (row.sleepScore === null) continue;
    const isLate = row.lastDose !== null && parseHHMM(row.lastDose) >= 15 * 60;
    if (isLate || row.caffeineMg >= 300) {
      lateScores.push(row.sleepScore);
    } else {
      cleanScores.push(row.sleepScore);
    }
  }

  let correlationNote = 'ZU WENIG DATEN FUER KOFFEIN/SCHLAF-KORRELATION (MIN. 2 TAGE).';
  if (lateScores.length > 0 && cleanScores.length > 0) {
    const avgLate = Math.round(lateScores.reduce((a, b) => a + b, 0) / lateScores.length);
    const avgClean = Math.round(cleanScores.reduce((a, b) => a + b, 0) / cleanScores.length);
    const diff = avgClean - avgLate;
    correlationNote =
      diff >= 3
        ? `SPAETES KOFFEIN (>=15:00): AVG ${avgLate} VS. FRUEH/CLEAN: AVG ${avgClean} (-${diff} PKT)`
        : `SPAETES KOFFEIN: AVG ${avgLate} VS. FRUEH/CLEAN: AVG ${avgClean} (DELTA ${diff >= 0 ? '-' : '+'}${Math.abs(diff)} PKT)`;
  }

  return {
    todayTotalMg,
    lastDoseTime,
    activeNowMg,
    estimatedAt2300Mg,
    sleepRiskAlert,
    sleepScoreAvg3d,
    sleepScoreCount3d: last3.length,
    latestSleep,
    correlationNote,
    dailyRows,
  };
}
