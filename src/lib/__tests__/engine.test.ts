import { describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATES } from '../../data/defaultPlan';
import { recommendWorkouts } from '../workoutEngine';
import { buildDailyMealPlan } from '../mealPlanner';
import { parseHealthSyncPayload } from '../healthSync';
import type { HealthSnapshot, LoggedWorkout } from '../../types';

const baseHealth: HealthSnapshot = {
  date: '2026-12-05',
  steps: 6500,
  activeKcal: 300,
  sleepHours: 7.5,
  cardioMinutes: 0,
  activities: [],
};

describe('workoutEngine – 2x/week adaptive recommendations', () => {
  it('recommends Push first on a completely fresh week', () => {
    const res = recommendWorkouts(DEFAULT_TEMPLATES, [], baseHealth, new Date('2026-12-05T14:00:00'));
    expect(res.recommendations[0].workout.id).toBe('push');
    expect(res.alreadyTrainedToday).toBeNull();
  });

  it('heavily penalizes Push when trained <24h ago and shifts to Pull or Beine', () => {
    const history: LoggedWorkout[] = [
      {
        id: 'h1',
        workoutId: 'push',
        workoutTitle: 'Push',
        completedAt: '2026-12-04T18:00:00',
      },
    ];
    const res = recommendWorkouts(DEFAULT_TEMPLATES, history, baseHealth, new Date('2026-12-05T14:00:00'));
    expect(res.recommendations[0].workout.id).not.toBe('push');
    const pushRec = res.recommendations.find((r) => r.workout.id === 'push')!;
    expect(pushRec.status).toBe('erholung');
  });

  it('deprioritizes Beine when high steps (>15k) are detected today', () => {
    const history: LoggedWorkout[] = [
      { id: 'h1', workoutId: 'push', workoutTitle: 'Push', completedAt: '2026-12-02T17:00:00' },
      { id: 'h2', workoutId: 'pull', workoutTitle: 'Pull', completedAt: '2026-12-03T17:00:00' },
    ];
    const tiredLegs: HealthSnapshot = { ...baseHealth, steps: 18500 };
    const res = recommendWorkouts(DEFAULT_TEMPLATES, history, tiredLegs, new Date('2026-12-05T14:00:00'));
    const legsRec = res.recommendations.find((r) => r.workout.id === 'legs')!;
    expect(legsRec.reasons.some((r) => r.includes('Schritt'))).toBe(true);
  });
});

describe('mealPlanner – gym time & Yazio meal timing', () => {
  const targets = { kcal: 2800, protein: 180, carbs: 320, fat: 80, addActiveKcalBonus: false };

  it('triggers urgent fast-carb alert when fasted and gym is in 45 minutes', () => {
    const plan = buildDailyMealPlan({
      nowMinutes: 16 * 60 + 45,
      gymMinutes: 17 * 60 + 30,
      isRestDay: false,
      mealsToday: [],
      targets,
      selectedWorkoutTitle: 'Push',
      selectedWorkoutId: 'push',
    });
    expect(plan.hasEatenToday).toBe(false);
    expect(plan.urgentBanner?.level).toBe('urgent');
    expect(plan.timeline.some((s) => s.type === 'urgent_pre')).toBe(true);
  });

  it('plans Basis, Pre-Workout, Snack, Gym, Post-Workout summing to remaining kcal', () => {
    const plan = buildDailyMealPlan({
      nowMinutes: 11 * 60,
      gymMinutes: 18 * 60,
      isRestDay: false,
      mealsToday: [],
      targets,
      selectedWorkoutTitle: 'Beine',
      selectedWorkoutId: 'legs',
    });
    const plannedMeals = plan.timeline.filter((s) => s.type !== 'gym' && s.type !== 'eaten');
    const sumKcal = plannedMeals.reduce((acc, s) => acc + s.kcal, 0);
    expect(sumKcal).toBe(targets.kcal);
    expect(plan.timeline.some((s) => s.type === 'pre_meal')).toBe(true);
    expect(plan.timeline.some((s) => s.type === 'post_meal')).toBe(true);
  });
});

describe('healthSync – Apple Health / Yazio deep-link parsing', () => {
  it('parses gymcoach://sync query params and groups close Yazio samples', () => {
    const url = 'gymcoach://sync?kcal=1250&protein=92&carbs=140&fat=34&lastMeal=13:15&steps=9100';
    const parsed = parseHealthSyncPayload(url, '2026-12-05');
    expect(parsed).not.toBeNull();
    expect(parsed?.meals[0].kcal).toBe(1250);
    expect(parsed?.meals[0].time).toBe('13:15');
    expect(parsed?.health.steps).toBe(9100);

    const jsonPayload = JSON.stringify({
      date: '2026-12-05',
      samples: [
        { startDate: '2026-12-05T12:10:00', kcal: 400, protein: 30 },
        { startDate: '2026-12-05T12:20:00', kcal: 250, carbs: 45 },
        { startDate: '2026-12-05T16:00:00', kcal: 300, protein: 25 },
      ],
    });
    const grouped = parseHealthSyncPayload(jsonPayload, '2026-12-05');
    expect(grouped?.meals.length).toBe(2);
    expect(grouped?.meals[0].kcal).toBe(650);
    expect(grouped?.meals[0].protein).toBe(30);
    expect(grouped?.meals[0].carbs).toBe(45);
  });
});
