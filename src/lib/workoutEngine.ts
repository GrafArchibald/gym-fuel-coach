import { DEFAULT_MUSCLE_TARGETS, MUSCLE_META, getTodayISO } from '../data/defaultPlan';
import type {
  HealthSnapshot,
  LoggedWorkout,
  MuscleGroup,
  MuscleStat,
  WorkoutRecommendation,
  WorkoutTemplate,
} from '../types';

const ALL_MUSCLES = Object.keys(MUSCLE_META) as MuscleGroup[];
const SEQUENCE_BONUS: Record<string, number> = {
  push: 1.6,
  pull: 1.4,
  legs: 1.2,
  arms_core: 1.0,
};

export interface WorkoutEngineOutput {
  alreadyTrainedToday: LoggedWorkout | null;
  recommendations: WorkoutRecommendation[];
  muscleStats: MuscleStat[];
}

export function recommendWorkouts(
  templates: WorkoutTemplate[],
  history: LoggedWorkout[],
  healthToday: HealthSnapshot,
  now: Date = new Date(),
  muscleTargets: Partial<Record<MuscleGroup, number>> = DEFAULT_MUSCLE_TARGETS
): WorkoutEngineOutput {
  const nowMs = now.getTime();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const todayStr = getTodayISO(now);

  const templateMap = new Map<string, WorkoutTemplate>();
  templates.forEach((t) => templateMap.set(t.id, t));

  const hits7d: Record<MuscleGroup, number> = {
    chest: 0,
    shoulders: 0,
    back: 0,
    quads: 0,
    posterior_legs: 0,
    calves: 0,
    biceps: 0,
    triceps: 0,
    core: 0,
  };

  const hoursSinceLastHit: Record<MuscleGroup, number | null> = {
    chest: null,
    shoulders: null,
    back: null,
    quads: null,
    posterior_legs: null,
    calves: null,
    biceps: null,
    triceps: null,
    core: null,
  };

  const lastDoneByWorkout = new Map<string, number>();
  let alreadyTrainedToday: LoggedWorkout | null = null;

  for (const entry of history) {
    const tMs = new Date(entry.completedAt).getTime();
    if (Number.isNaN(tMs) || tMs > nowMs + 60_000) continue;

    if (getTodayISO(new Date(tMs)) === todayStr) {
      alreadyTrainedToday = entry;
    }

    const hoursAgo = Math.max(0, (nowMs - tMs) / 3_600_000);
    const prevWorkoutHours = lastDoneByWorkout.get(entry.workoutId);
    if (prevWorkoutHours === undefined || hoursAgo < prevWorkoutHours) {
      lastDoneByWorkout.set(entry.workoutId, hoursAgo);
    }

    const tmpl = templateMap.get(entry.workoutId);
    if (tmpl) {
      for (const [mKey, rawWeight] of Object.entries(tmpl.muscleWeights)) {
        const muscle = mKey as MuscleGroup;
        const weight = rawWeight ?? 0;
        if (weight <= 0) continue;

        if (nowMs - tMs <= sevenDaysMs) {
          hits7d[muscle] = Number((hits7d[muscle] + weight).toFixed(2));
        }
        if (weight >= 0.5) {
          const prev = hoursSinceLastHit[muscle];
          if (prev === null || hoursAgo < prev) {
            hoursSinceLastHit[muscle] = hoursAgo;
          }
        }
      }
    }

    // Count checked extra muscles (e.g. Waden on Beine, Bizeps/Trizeps on Push/Pull)
    if (Array.isArray(entry.extraMuscles)) {
      for (const extraM of entry.extraMuscles) {
        if (hits7d[extraM] === undefined) continue;
        if (nowMs - tMs <= sevenDaysMs) {
          hits7d[extraM] = Number((hits7d[extraM] + 0.8).toFixed(2));
        }
        const prev = hoursSinceLastHit[extraM];
        if (prev === null || hoursAgo < prev) {
          hoursSinceLastHit[extraM] = hoursAgo;
        }
      }
    }
  }

  const muscleStats: MuscleStat[] = ALL_MUSCLES.map((muscle) => {
    const meta = MUSCLE_META[muscle];
    const hrs = hoursSinceLastHit[muscle];
    const idealHours = meta.isLarge ? 48 : 30;
    const recoveryPercent =
      hrs === null ? 100 : Math.min(100, Math.round((hrs / idealHours) * 100));
    const target = muscleTargets[muscle] ?? 2.0;
    return {
      muscle,
      label: meta.label,
      isLarge: meta.isLarge,
      hits7d: Number(hits7d[muscle].toFixed(1)),
      target,
      hoursSinceLast: hrs !== null ? Math.round(hrs) : null,
      recoveryPercent,
    };
  });

  const recommendations: WorkoutRecommendation[] = templates.map((workout) => {
    let score = 0;
    const reasons: string[] = [];
    const underTargetMuscles: string[] = [];
    let needsRecovery = false;

    for (const [mKey, rawWeight] of Object.entries(workout.muscleWeights)) {
      const muscle = mKey as MuscleGroup;
      const weight = rawWeight ?? 0;
      if (weight <= 0) continue;

      const meta = MUSCLE_META[muscle];
      const target = muscleTargets[muscle] ?? 2.0;
      const deficit = Math.max(0, target - hits7d[muscle]);
      score += weight * deficit * (meta.isLarge ? 1.35 : 1.0);

      if (weight >= 0.8 && hits7d[muscle] < target) {
        underTargetMuscles.push(`${meta.label} (${hits7d[muscle].toFixed(1)}/${target.toFixed(1)}X)`);
      }

      const hrs = hoursSinceLastHit[muscle];
      if (hrs !== null) {
        if (meta.isLarge && weight >= 0.5) {
          if (hrs < 24) {
            score -= 10.0;
            needsRecovery = true;
            reasons.push(`${meta.label} VOR ${Math.round(hrs)}H BELASTET`);
          } else if (hrs < 44) {
            score -= 4.0;
            reasons.push(`${meta.label} IN REGENERATION (${Math.round(hrs)}H)`);
          }
        } else if (!meta.isLarge && weight >= 0.8) {
          if (hrs < 18) {
            score -= 6.0;
            needsRecovery = true;
            reasons.push(`${meta.label} VOR ${Math.round(hrs)}H BELASTET`);
          } else if (hrs < 30) {
            score -= 2.0;
          }
        }
      }
    }

    if (underTargetMuscles.length > 0) {
      reasons.unshift(`ZIEL OFFEN: ${underTargetMuscles.slice(0, 2).join(', ')}`);
    }

    const lastDoneHours = lastDoneByWorkout.get(workout.id);
    if (lastDoneHours === undefined) {
      score += SEQUENCE_BONUS[workout.id] ?? 1.0;
      reasons.push('DIESE WOCHE NOCH NICHT ABSOLVIERT');
    } else {
      const daysAgo = lastDoneHours / 24;
      score += Math.min(2.5, daysAgo * 0.35);
      if (daysAgo >= 3) {
        reasons.push(`LETZTE SESSION VOR ${Math.round(daysAgo)} TAGEN`);
      }
    }

    if (workout.id === 'legs') {
      if (healthToday.steps >= 15000 || healthToday.cardioMinutes >= 40) {
        score -= 2.2;
        reasons.push('HOHE SCHRITT-/CARDIO-LAST HEUTE');
      }
      if (healthToday.sleepHours > 0 && healthToday.sleepHours < 5.5) {
        score -= 1.5;
        reasons.push('KURZER SCHLAF (<5.5H) // BEINE GEDROSSELT');
      }
    }

    const status: WorkoutRecommendation['status'] = needsRecovery
      ? 'erholung'
      : score >= 3.0
        ? 'optimal'
        : 'gut';

    return {
      workout,
      score: Number(score.toFixed(2)),
      status,
      reasons: reasons.slice(0, 3),
    };
  });

  recommendations.sort((a, b) => b.score - a.score);

  return {
    alreadyTrainedToday,
    recommendations,
    muscleStats,
  };
}
