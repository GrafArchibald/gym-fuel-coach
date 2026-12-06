import { getTodayISO } from '../data/defaultPlan';
import type { HealthSnapshot, MealEntry, SleepRecord } from '../types';

export interface ParsedHealthSync {
  meals: MealEntry[];
  health: Partial<HealthSnapshot>;
  sleepRecords: SleepRecord[];
  bodyWeightKg?: number;
  summaryText: string;
}

interface RawSample {
  time?: string;
  startDate?: string;
  label?: string;
  name?: string;
  kcal?: number;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

interface RawSleepItem {
  date?: string;
  score?: number;
  sleepScore?: number;
  hours?: number;
  sleepHours?: number;
}

function toHHMM(input?: string): string {
  if (!input) return '12:00';
  const hhmm = /(\d{1,2}):(\d{2})/.exec(input);
  if (hhmm && input.length <= 8) {
    return `${String(Number(hhmm[1])).padStart(2, '0')}:${hhmm[2]}`;
  }
  const d = new Date(input);
  if (!Number.isNaN(d.getTime())) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  if (hhmm) {
    return `${String(Number(hhmm[1])).padStart(2, '0')}:${hhmm[2]}`;
  }
  return '12:00';
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function decodeBase64Url(str: string): string {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function parseSingleNumber(token: string, isIntegerMetric = false): number | null {
  const cleaned = token.replace(/[^0-9.,-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === ',') return null;

  let normalized = cleaned;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // German format e.g. 1.250,5
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // US format e.g. 1,250.5
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    normalized = cleaned.replace(',', '.');
  } else if (lastDot !== -1 && isIntegerMetric && /^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    // German thousands separator on integer metrics (e.g. 8.420 steps, 1.850 kcal)
    normalized = cleaned.replace(/\./g, '');
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function extractNumbers(raw: unknown, isIntegerMetric = false): number[] {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? [raw] : [];
  }
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const results: number[] = [];
  for (const part of trimmed.split(/[\r\n;]+/)) {
    const p = part.trim();
    if (!p) continue;
    const parsed = parseSingleNumber(p, isIntegerMetric);
    if (parsed !== null) results.push(parsed);
  }
  return results;
}

function sumNumbers(raw: unknown, isIntegerMetric = false): number | undefined {
  const nums = extractNumbers(raw, isIntegerMetric);
  if (nums.length === 0) return undefined;
  return nums.reduce((acc, n) => acc + n, 0);
}

function firstNumber(raw: unknown, isIntegerMetric = false): number | undefined {
  const nums = extractNumbers(raw, isIntegerMetric);
  return nums.length > 0 ? nums[0] : undefined;
}

function groupSamplesIntoMeals(samples: RawSample[], dateStr: string): MealEntry[] {
  const normalized = samples
    .map((s) => ({
      time: toHHMM(s.time || s.startDate),
      label: (s.label || s.name || '').toUpperCase(),
      kcal: sumNumbers(s.kcal ?? s.calories, true) ?? 0,
      protein: sumNumbers(s.protein, false) ?? 0,
      carbs: sumNumbers(s.carbs, false) ?? 0,
      fat: sumNumbers(s.fat, false) ?? 0,
    }))
    .filter((s) => s.kcal > 0 || s.protein > 0 || s.carbs > 0 || s.fat > 0)
    .sort((a, b) => toMinutes(a.time) - toMinutes(b.time));

  const grouped: MealEntry[] = [];

  for (const item of normalized) {
    const prev = grouped[grouped.length - 1];
    if (prev && Math.abs(toMinutes(item.time) - toMinutes(prev.time)) <= 25) {
      prev.kcal = Math.round(prev.kcal + item.kcal);
      prev.protein = Math.round(prev.protein + item.protein);
      prev.carbs = Math.round(prev.carbs + item.carbs);
      prev.fat = Math.round(prev.fat + item.fat);
      if (item.label && !prev.label.includes(item.label)) {
        prev.label = prev.label ? `${prev.label}, ${item.label}` : item.label;
      }
    } else {
      const mealIdx = grouped.length + 1;
      grouped.push({
        id: `ah-${dateStr}-${mealIdx}-${item.time}`,
        date: dateStr,
        time: item.time,
        label: item.label || `RATION #${mealIdx}`,
        kcal: Math.round(item.kcal),
        protein: Math.round(item.protein),
        carbs: Math.round(item.carbs),
        fat: Math.round(item.fat),
        source: 'apple_health',
      });
    }
  }

  return grouped;
}

export function parseHealthSyncPayload(rawInput: string, todayStr = getTodayISO()): ParsedHealthSync | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return null;

  let payloadObj: Record<string, unknown> | null = null;

  if (trimmed.includes('://') || trimmed.startsWith('?')) {
    try {
      const sanitizedUrl = trimmed
        .replace(/\r\n/g, '%0A')
        .replace(/[\r\n]/g, '%0A')
        .replace(/\s*&\s*/g, '&')
        .replace(/\s*=\s*/g, '=');
      const url = sanitizedUrl.startsWith('?')
        ? new URL(`http://local/${sanitizedUrl}`)
        : new URL(sanitizedUrl);
      const dataParam = url.searchParams.get('data') || url.searchParams.get('sync');
      if (dataParam) {
        try {
          payloadObj = JSON.parse(dataParam);
        } catch {
          try {
            payloadObj = JSON.parse(decodeURIComponent(dataParam));
          } catch {
            payloadObj = JSON.parse(decodeBase64Url(dataParam));
          }
        }
      } else {
        const obj: Record<string, unknown> = {};
        for (const [k, v] of url.searchParams.entries()) {
          const key = k.trim();
          const val = v.trim();
          if (!key || !val) continue;
          obj[key] = val;
        }
        if (Object.keys(obj).length > 0) payloadObj = obj;
      }
    } catch {
      return null;
    }
  } else {
    try {
      payloadObj = JSON.parse(trimmed);
    } catch {
      try {
        payloadObj = JSON.parse(decodeBase64Url(trimmed));
      } catch {
        return null;
      }
    }
  }

  if (!payloadObj || typeof payloadObj !== 'object') return null;

  const dateStr =
    typeof payloadObj.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payloadObj.date)
      ? payloadObj.date
      : todayStr;

  let meals: MealEntry[] = [];
  const rawList = (payloadObj.samples || payloadObj.meals) as RawSample[] | undefined;

  if (Array.isArray(rawList) && rawList.length > 0) {
    meals = groupSamplesIntoMeals(rawList, dateStr);
  } else {
    const totalKcal = sumNumbers(payloadObj.kcal ?? payloadObj.totalKcal ?? payloadObj.calories, true) ?? 0;
    const totalProtein = sumNumbers(payloadObj.protein ?? payloadObj.totalProtein, false) ?? 0;
    const totalCarbs = sumNumbers(payloadObj.carbs ?? payloadObj.totalCarbs, false) ?? 0;
    const totalFat = sumNumbers(payloadObj.fat ?? payloadObj.totalFat, false) ?? 0;

    if (totalKcal > 0 || totalProtein > 0) {
      const mealTime = toHHMM(
        String(payloadObj.lastMealTime || payloadObj.lastMeal || payloadObj.time || '')
      );
      meals = [
        {
          id: `ah-sum-${dateStr}-${mealTime}`,
          date: dateStr,
          time: mealTime,
          label: 'YAZIO SYNC',
          kcal: Math.round(totalKcal),
          protein: Math.round(totalProtein),
          carbs: Math.round(totalCarbs),
          fat: Math.round(totalFat),
          source: 'apple_health',
        },
      ];
    }
  }

  const health: Partial<HealthSnapshot> = {
    date: dateStr,
    syncedAt: new Date().toISOString(),
  };

  const stepsNum = sumNumbers(payloadObj.steps, true);
  if (stepsNum !== undefined) health.steps = Math.round(stepsNum);

  const activeKcalNum = sumNumbers(payloadObj.activeKcal, true);
  if (activeKcalNum !== undefined) health.activeKcal = Math.round(activeKcalNum);

  const sleepHoursNum = firstNumber(payloadObj.sleepHours, false);
  if (sleepHoursNum !== undefined) health.sleepHours = Number(sleepHoursNum.toFixed(1));

  const sleepScoreNum = firstNumber(payloadObj.sleepScore, true);
  if (sleepScoreNum !== undefined) health.sleepScore = Math.round(sleepScoreNum);

  const restingHrNum = firstNumber(payloadObj.restingHr, true);
  if (restingHrNum !== undefined) health.restingHr = Math.round(restingHrNum);

  const cardioNum = sumNumbers(
    payloadObj.cardioMinutes ?? payloadObj.activeMinutes ?? payloadObj.activeZoneMinutes,
    true
  );
  if (cardioNum !== undefined) {
    health.cardioMinutes = Math.round(cardioNum);
  }
  if (Array.isArray(payloadObj.activities)) {
    health.activities = payloadObj.activities.map(String);
  } else if (Array.isArray(payloadObj.workouts)) {
    health.activities = payloadObj.workouts.map(String);
  }

  const sleepRecords: SleepRecord[] = [];
  if (Array.isArray(payloadObj.sleepHistory)) {
    for (const item of payloadObj.sleepHistory as RawSleepItem[]) {
      const sc = firstNumber(item.score ?? item.sleepScore, true) ?? 0;
      if (sc > 0 && item.date) {
        sleepRecords.push({
          date: item.date,
          score: Math.round(sc),
          hours: Number((firstNumber(item.hours ?? item.sleepHours, false) ?? 0).toFixed(1)),
          source: 'google_health',
        });
      }
    }
  } else if (health.sleepScore && health.sleepScore > 0) {
    sleepRecords.push({
      date: dateStr,
      score: health.sleepScore,
      hours: health.sleepHours || 0,
      source: 'google_health',
    });
  }

  const rawWeight = firstNumber(payloadObj.bodyWeightKg ?? payloadObj.bodyWeight ?? payloadObj.weight, false);
  const parsedWeight = rawWeight !== undefined ? Number(rawWeight.toFixed(1)) : undefined;
  const bodyWeightKg = parsedWeight && parsedWeight >= 35 && parsedWeight <= 250 ? parsedWeight : undefined;

  const totalKcal = meals.reduce((s, m) => s + m.kcal, 0);
  const parts: string[] = [];
  if (meals.length > 0) parts.push(`${meals.length} RATION // ${totalKcal}KC`);
  if (bodyWeightKg) parts.push(`BW ${bodyWeightKg}KG`);
  if (health.steps) parts.push(`${health.steps} STEPS`);
  if (health.sleepScore) parts.push(`SLEEP ${health.sleepScore}`);

  return {
    meals,
    health,
    sleepRecords,
    bodyWeightKg,
    summaryText: parts.length > 0 ? parts.join(' | ') : 'SYNC OK',
  };
}

export function buildDemoSyncPayload(todayStr = getTodayISO()): string {
  const base = new Date(`${todayStr}T12:00:00`);
  const d1 = new Date(base.getTime() - 86_400_000).toISOString().slice(0, 10);
  const d2 = new Date(base.getTime() - 2 * 86_400_000).toISOString().slice(0, 10);

  const demo = {
    date: todayStr,
    bodyWeightKg: 88.0,
    steps: 8420,
    activeKcal: 460,
    sleepHours: 7.4,
    sleepScore: 84,
    restingHr: 54,
    cardioMinutes: 0,
    activities: ['WALK 35M'],
    sleepHistory: [
      { date: todayStr, score: 84, hours: 7.4 },
      { date: d1, score: 76, hours: 6.8 },
      { date: d2, score: 83, hours: 7.6 },
    ],
    samples: [
      { time: '14:10', label: 'SOJAGRANULAT + KARTOFFELN', kcal: 780, protein: 72, carbs: 85, fat: 14 },
    ],
  };
  return JSON.stringify(demo);
}
