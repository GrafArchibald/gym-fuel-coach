export type MuscleGroup =
  | 'chest'
  | 'shoulders'
  | 'back'
  | 'quads'
  | 'posterior_legs'
  | 'calves'
  | 'biceps'
  | 'triceps'
  | 'core';

export type ExerciseTag = 'fest' | 'optional' | 'supersatz' | 'variante';

export interface SetSpec {
  setNumber: number;
  weight: string;
  reps: string;
}

export interface ExerciseItem {
  id: string;
  name: string;
  altName?: string;
  useAlt?: boolean;
  sets: number;
  reps: string;
  weight: string;
  setPlan: SetSpec[];
  tag: ExerciseTag;
  note?: string;
}

export interface WorkoutTemplate {
  id: 'push' | 'pull' | 'legs' | 'arms_core' | string;
  title: string;
  shortTitle: string;
  subtitle: string;
  muscleWeights: Partial<Record<MuscleGroup, number>>;
  extraMuscleOptions: MuscleGroup[];
  exercises: ExerciseItem[];
}

export interface LoggedWorkout {
  id: string;
  workoutId: string;
  workoutTitle: string;
  completedAt: string;
  completedExercises?: string[];
  extraMuscles?: MuscleGroup[];
}

export interface MealEntry {
  id: string;
  date: string;
  time: string;
  label: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  source: 'apple_health' | 'manual';
}

export interface CaffeineEntry {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  mg: number;
  label: string;
  timestamp?: string; // ISO
}

export interface AlcoholEntry {
  id: string;
  timestamp: string; // ISO
  glasses: number;
}

export interface DisciplineEntry {
  id: string;
  timestamp: string; // ISO
}

export interface VitaminDEntry {
  id: string;
  timestamp: string; // ISO
}

export type FoodCategory = 'protein' | 'carbs' | 'fat';

export interface FoodSourceItem {
  id: string;
  name: string;
  category: FoodCategory;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
}

export interface SleepRecord {
  date: string; // YYYY-MM-DD
  score: number; // 0-100 Google Health Sleep Score
  hours: number;
  source: 'google_health' | 'sync';
}

export interface HealthSnapshot {
  date: string;
  syncedAt?: string;
  steps: number;
  activeKcal: number;
  sleepHours: number;
  sleepScore?: number;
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

export type UiStyle = 'tactical' | 'casio-lcd';

export interface CasioThemeConfig {
  preset: 'classic-olive' | 'illuminator' | 'retro-amber' | 'ice-blue' | 'night-stealth' | 'custom';
  lcdBg: string;
  ink: string;
  accent1: string; // Top clock/BW cutouts & active nav
  accent2: string; // Middle 3-window strip (Radar, Day-bar, Next Ops)
  accent3: string; // Telemetry strip & main LCD viewport
  accent4: string; // Micro-engravings & 4 second-pulse bars
}

export interface ThemeConfig {
  preset: 'night-red' | 'casio-white' | 'mil-amber' | 'lcd-green' | 'custom';
  bg: string;
  fg: string;
  dim: string;
  line: string;
  panel: string;
  fontSizePx: number;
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
  time: string;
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
  muscleTargets: Record<MuscleGroup, number>;
  workoutHistory: LoggedWorkout[];
  meals: MealEntry[];
  caffeineLogs: CaffeineEntry[];
  alcoholLogs: AlcoholEntry[];
  alcoholStartAt: string;
  disciplineLogs: DisciplineEntry[];
  disciplineStartAt: string;
  vitaminDLogs: VitaminDEntry[];
  sleepLogs: SleepRecord[];
  health: HealthSnapshot;
  targets: MacroTargets;
  bodyWeightKg: number;
  uiStyle: UiStyle;
  casioTheme: CasioThemeConfig;
  theme: ThemeConfig;
  savedCustomTheme: ThemeConfig | null;
  hideNutrition: boolean;
  manualMode: boolean;
  cloudSync: {
    enabled: boolean;
    gistId: string;
    token: string;
    lastSyncedAt?: string;
  };
  foodSources: FoodSourceItem[];
  gymTime: string;
  isRestDay: boolean;
  selectedWorkoutId: string | null;
  checkedExercises: Record<string, boolean>;
  checkedExtraMuscles: MuscleGroup[];
}
