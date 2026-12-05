import { describe, expect, it } from 'vitest';
import { createInitialState, DEFAULT_TEMPLATES, parseSetProgression } from '../../data/defaultPlan';
import { recommendWorkouts } from '../workoutEngine';
import { buildDailyMealPlan } from '../mealPlanner';
import { parseHealthSyncPayload } from '../healthSync';
import { analyzeCaffeineAndSleep, computeStreak } from '../caffeineSleep';
import type { CaffeineEntry, HealthSnapshot, LoggedWorkout, SleepRecord } from '../../types';

const baseHealth: HealthSnapshot = {
  date: '2026-12-05',
  steps: 6500,
  activeKcal: 300,
  sleepHours: 7.5,
  cardioMinutes: 0,
  activities: [],
};

describe('defaultPlan – Ruben per-set pyramid & nutrition defaults', () => {
  it('parses per-set weight and rep progression (45-55-55 x 10-9-8)', () => {
    const sets = parseSetProgression(3, '45-55-55', '10-9-8');
    expect(sets).toEqual([
      { setNumber: 1, weight: '45KG', reps: '10' },
      { setNumber: 2, weight: '55KG', reps: '9' },
      { setNumber: 3, weight: '55KG', reps: '8' },
    ]);
  });

  it('initializes Ruben nutrition targets (2150 kcal, 200P, 200C, 47F, 88kg) and night-red Casio theme', () => {
    const s = createInitialState();
    expect(s.targets.kcal).toBe(2150);
    expect(s.targets.protein).toBe(200);
    expect(s.targets.carbs).toBe(200);
    expect(s.targets.fat).toBe(47);
    expect(s.bodyWeightKg).toBe(88);
    expect(s.theme.preset).toBe('night-red');
  });
});

describe('workoutEngine – 2x/week adaptive recommendations & extraMuscles', () => {
  it('counts checked extraMuscles (e.g. calves on Beine) toward 7-day hits', () => {
    const history: LoggedWorkout[] = [
      {
        id: 'h1',
        workoutId: 'legs',
        workoutTitle: 'BEINE',
        completedAt: '2026-12-04T18:00:00',
        extraMuscles: ['calves'],
      },
    ];
    const res = recommendWorkouts(DEFAULT_TEMPLATES, history, baseHealth, new Date('2026-12-05T14:00:00'));
    const calvesStat = res.muscleStats.find((m) => m.muscle === 'calves')!;
    expect(calvesStat.hits7d).toBeGreaterThan(0);
  });

  it('heavily penalizes Push when trained <24h ago', () => {
    const history: LoggedWorkout[] = [
      { id: 'h1', workoutId: 'push', workoutTitle: 'PUSH', completedAt: '2026-12-04T18:00:00' },
    ];
    const res = recommendWorkouts(DEFAULT_TEMPLATES, history, baseHealth, new Date('2026-12-05T14:00:00'));
    expect(res.recommendations[0].workout.id).not.toBe('push');
    expect(res.recommendations.find((r) => r.workout.id === 'push')?.status).toBe('erholung');
  });
});

describe('mealPlanner – 100% vegan meal suggestions & timing', () => {
  const targets = { kcal: 2150, protein: 200, carbs: 200, fat: 47, addActiveKcalBonus: false };

  it('uses exclusively vegan meal suggestions (no meat/dairy/honey/whey)', () => {
    const plan = buildDailyMealPlan({
      nowMinutes: 11 * 60,
      gymMinutes: 18 * 60,
      isRestDay: false,
      mealsToday: [],
      targets,
      selectedWorkoutTitle: 'BEINE',
      selectedWorkoutId: 'legs',
    });
    const allText = plan.timeline.map((s) => s.suggestion.toLowerCase()).join(' ');
    expect(allText).not.toMatch(/hähnchen|lachs|whey|eier|honig|magerquark/);
    const plannedMeals = plan.timeline.filter((s) => s.type !== 'gym' && s.type !== 'eaten');
    expect(plannedMeals.reduce((acc, s) => acc + s.kcal, 0)).toBe(2150);
  });
});

describe('caffeineSleep – 3-day Sleep Score average, caffeine decay & clean streaks', () => {
  it('computes 3-day sleep score average and caffeine remaining at 23:00', () => {
    const caff: CaffeineEntry[] = [
      { id: 'c1', date: '2026-12-05', time: '13:00', mg: 200, label: 'BOOSTER' },
    ];
    const sleeps: SleepRecord[] = [
      { date: '2026-12-05', score: 84, hours: 7.5, source: 'google_health' },
      { date: '2026-12-04', score: 75, hours: 6.8, source: 'google_health' },
      { date: '2026-12-03', score: 81, hours: 7.4, source: 'google_health' },
      { date: '2026-12-02', score: 60, hours: 5.5, source: 'google_health' },
    ];
    const res = analyzeCaffeineAndSleep(caff, sleeps, '2026-12-05', 18 * 60);
    expect(res.sleepScoreAvg3d).toBe(80);
    expect(res.sleepScoreCount3d).toBe(3);
    expect(res.activeNowMg).toBe(100);
    expect(res.estimatedAt2300Mg).toBe(50);
  });

  it('computes clean streak days/hours and resets to 0 on new log', () => {
    const now = new Date('2026-12-05T16:00:00Z');
    const s1 = computeStreak('2026-12-02T10:00:00Z', '2026-12-01T00:00:00Z', now);
    expect(s1.days).toBe(3);
    expect(s1.hours).toBe(6);
    expect(s1.formatted).toBe('03D 06H 00M');

    const sReset = computeStreak('2026-12-05T16:00:00Z', '2026-12-01T00:00:00Z', now);
    expect(sReset.days).toBe(0);
    expect(sReset.hours).toBe(0);
  });
});

describe('healthSync – sleepScore & vegan Yazio parsing', () => {
  it('parses sleepScore and sleepHistory into SleepRecord entries', () => {
    const url = 'gymcoach://sync?kcal=1150&protein=104&lastMeal=13:20&steps=8400&sleepScore=84&sleepHours=7.4';
    const parsed = parseHealthSyncPayload(url, '2026-12-05');
    expect(parsed?.sleepRecords.length).toBe(1);
    expect(parsed?.sleepRecords[0].score).toBe(84);
  });
});
