export type MuscleGroup =
  | 'chest'
  | 'shoulders'
  | 'back'
  | 'quads'
  | 'posterior_legs'
  | 'biceps'
  | 'triceps'
  | 'core';

export type ExerciseTag = 'fest' | 'optional' | 'supersatz' | 'variante';

export interface ExerciseItem {
  id: string;
  name: string;
  altName?: string;
  useAlt?: boolean;
  sets: number;
  reps: string;
  weight: string;
  tag: ExerciseTag;
  note?: string;
}

export interface WorkoutTemplate {
  id: 'push' | 'pull' | 'legs' | 'arms_core' | string;
  title: string;
  shortTitle: string;
  subtitle: string;
  accent: string;
  muscleWeights: Partial<Record<MuscleGroup, number>>;
  exercises: ExerciseItem[];
}

export interface LoggedWorkout {
  id: string;
  workoutId: string;
  workoutTitle: string;
  completedAt: string; // ISO string
  includedOptional?: boolean;
  durationMinutes?: number;
  notes?: string;
}

export interface MealEntry {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  label: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  source: 'apple_health' | 'manual';
}

export interface HealthSnapshot {
  date: string; // YYYY-MM-DD
  syncedAt?: string;
  steps: number;
  activeKcal: number;
  sleepHours: number;
  restingHr?: number;
  cardioMinutes: number;
  activities: string[];
}

export interface MacroTargets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  addActiveKcalBonus: boolean;
}

export interface MuscleStat {
  muscle: MuscleGroup;
  label: string;
  isLarge: boolean;
  hits7d: number;
  target: number;
  hoursSinceLast: number | null;
  recoveryPercent: number;
}

export interface WorkoutRecommendation {
  workout: WorkoutTemplate;
  score: number;
  status: 'optimal' | 'gut' | 'erholung';
  reasons: string[];
}

export interface PlannedMealSlot {
  id: string;
  time: string; // HH:MM
  endTime?: string;
  title: string;
  type: 'eaten' | 'pre_meal' | 'pre_snack' | 'urgent_pre' | 'gym' | 'post_meal' | 'meal';
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  suggestion: string;
}

export interface DailyMealPlanResult {
  effectiveTargets: { kcal: number; protein: number; carbs: number; fat: number };
  eaten: { kcal: number; protein: number; carbs: number; fat: number };
  remaining: { kcal: number; protein: number; carbs: number; fat: number };
  hasEatenToday: boolean;
  lastMealTime: string | null;
  urgentBanner: {
    level: 'urgent' | 'info' | 'good';
    title: string;
    message: string;
  } | null;
  timeline: PlannedMealSlot[];
}

export interface AppState {
  templates: WorkoutTemplate[];
  workoutHistory: LoggedWorkout[];
  meals: MealEntry[];
  health: HealthSnapshot;
  targets: MacroTargets;
  gymTime: string; // HH:MM
  isRestDay: boolean;
  selectedWorkoutId: string | null;
  activeSessionChecks: Record<string, boolean[]>;
}
