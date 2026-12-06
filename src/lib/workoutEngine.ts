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
  consecutiveTrainingDays: number;
  restRecommended: boolean;
  restReason: string | null;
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
  const trainedDates = new Set<string>();
  let alreadyTrainedToday: LoggedWorkout | null = null;
  let lastWorkoutId: string | null = null;
  let lastWorkoutHoursAgo: number | null = null;

  for (const entry of history) {
    const tMs = new Date(entry.completedAt).getTime();
    if (Number.isNaN(tMs) || tMs > nowMs + 60_000) continue;

    const dStr = getTodayISO(new Date(tMs));
    if (entry.workoutId !== 'cardio') {
      trainedDates.add(dStr);
    }

    if (dStr === todayStr && entry.workoutId !== 'cardio') {
      alreadyTrainedToday = entry;
    }

    const hoursAgo = Math.max(0, (nowMs - tMs) / 3_600_000);
    if (entry.workoutId !== 'cardio' && (lastWorkoutHoursAgo === null || hoursAgo < lastWorkoutHoursAgo)) {
      lastWorkoutHoursAgo = hoursAgo;
      lastWorkoutId = entry.workoutId;
    }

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

  let consecutiveTrainingDays = 0;
  for (let offset = 1; offset <= 7; offset++) {
    const checkDate = getTodayISO(new Date(nowMs - offset * 86_400_000));
    if (trainedDates.has(checkDate)) {
      consecutiveTrainingDays++;
    } else {
      break;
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

  const sleepScore = healthToday.sleepScore ?? 0;
  const lowReadiness =
    (sleepScore > 0 && sleepScore < 65) ||
    (healthToday.sleepHours > 0 && healthToday.sleepHours < 5.5);
  const highReadiness = sleepScore >= 80 || healthToday.sleepHours >= 7.5;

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

    // Intelligent Synergist & Systemic Overlap Logic (within last 28h)
    if (lastWorkoutHoursAgo !== null && lastWorkoutHoursAgo < 28) {
      if (lastWorkoutId === 'legs' && workout.id === 'pull') {
        score -= 1.8;
        reasons.push('UNTERER RUECKEN GESTERN BEI BEINEN/RDL BELASTET');
      }
      if (lastWorkoutId === 'pull' && workout.id === 'legs') {
        score -= 1.5;
        reasons.push('RUECKENSTRECKER GESTERN BEI PULL BELASTET');
      }
      if (lastWorkoutId === 'push' && workout.id === 'arms_core') {
        score -= 1.2;
        reasons.push('TRIZEPS GESTERN BEI PUSH VORERMUEDET');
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
      if (healthToday.steps >= 14000 || healthToday.cardioMinutes >= 35) {
        score -= 2.4;
        reasons.push('HOHE SCHRITT-/CARDIO-LAST HEUTE');
      }
    }

    if (lowReadiness) {
      if (workout.id === 'legs' || workout.id === 'pull') {
        score -= 2.2;
        reasons.push('NIEDRIGER SLEEP SCORE -> ZNS SCHONEN');
      } else if (workout.id === 'arms_core') {
        score += 1.2;
        reasons.push('LEICHTE ZNS-LAST BEI NIEDRIGEM SCHLAF');
      }
    } else if (highReadiness && (workout.id === 'legs' || workout.id === 'push' || workout.id === 'pull')) {
      score += 0.6;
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

  const allRecovering = recommendations.every((r) => r.status === 'erholung');
  const restRecommended =
    !alreadyTrainedToday &&
    (consecutiveTrainingDays >= 3 || allRecovering || (lowReadiness && consecutiveTrainingDays >= 2));
  let restReason: string | null = null;
  if (consecutiveTrainingDays >= 3) {
    restReason = `${consecutiveTrainingDays} TAGE IN FOLGE TRAINIERT // REST DAY FUER MAX. WACHSTUM EMPFOHLEN`;
  } else if (allRecovering) {
    restReason = 'ALLE HAUPTMUSKELN IN REGENERATION // HEUTE REST ODER LEICHTES CARDIO';
  } else if (lowReadiness && consecutiveTrainingDays >= 2) {
    restReason = 'NIEDRIGE ERHOLUNG + 2 TRAININGSTAGE -> REST EMPFOHLEN';
  }

  return {
    alreadyTrainedToday,
    consecutiveTrainingDays,
    restRecommended,
    restReason,
    recommendations,
    muscleStats,
  };
}
