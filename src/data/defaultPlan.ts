import type { AppState, CasioThemeConfig, FoodSourceItem, MuscleGroup, SetSpec, ThemeConfig, WorkoutTemplate } from '../types';

export const MUSCLE_META: Record<MuscleGroup, { label: string; isLarge: boolean }> = {
  chest: { label: 'BRUST', isLarge: true },
  shoulders: { label: 'SCHULTER', isLarge: true },
  back: { label: 'RUECKEN', isLarge: true },
  quads: { label: 'QUADS', isLarge: true },
  posterior_legs: { label: 'HAMS/GLUTES', isLarge: true },
  calves: { label: 'WADEN', isLarge: false },
  biceps: { label: 'BIZEPS', isLarge: false },
  triceps: { label: 'TRIZEPS', isLarge: false },
  core: { label: 'CORE', isLarge: false },
};

export const THEME_PRESETS: Record<Exclude<ThemeConfig['preset'], 'custom'>, ThemeConfig> = {
  'night-red': {
    preset: 'night-red',
    bg: '#000000',
    panel: '#050101',
    fg: '#c41e1e',
    dim: '#7a1616',
    line: '#450d0d',
    fontSizePx: 12,
  },
  'casio-white': {
    preset: 'casio-white',
    bg: '#ffffff',
    panel: '#f5f5f3',
    fg: '#0a0a0a',
    dim: '#4a4a4a',
    line: '#1a1a1a',
    fontSizePx: 12,
  },
  'mil-amber': {
    preset: 'mil-amber',
    bg: '#000000',
    panel: '#060400',
    fg: '#d97706',
    dim: '#854d0e',
    line: '#452606',
    fontSizePx: 12,
  },
  'lcd-green': {
    preset: 'lcd-green',
    bg: '#000000',
    panel: '#010602',
    fg: '#1ea849',
    dim: '#11632b',
    line: '#0a3b1a',
    fontSizePx: 12,
  },
};

export const CASIO_THEME_PRESETS: Record<Exclude<CasioThemeConfig['preset'], 'custom'>, CasioThemeConfig> = {
  'classic-olive': {
    preset: 'classic-olive',
    lcdBg: '#aeb99d',
    ink: '#151a13',
    accent1: '#b53028',
    accent2: '#3b82b8',
    accent3: '#d8ddd2',
    accent4: '#c4a265',
  },
  illuminator: {
    preset: 'illuminator',
    lcdBg: '#bcc3bc',
    ink: '#111412',
    accent1: '#8fa8db',
    accent2: '#8fa8db',
    accent3: '#d9dfe3',
    accent4: '#d4b25c',
  },
  'retro-amber': {
    preset: 'retro-amber',
    lcdBg: '#cfb17a',
    ink: '#1d1408',
    accent1: '#c84b18',
    accent2: '#3f7399',
    accent3: '#e8d7b2',
    accent4: '#e0be78',
  },
  'ice-blue': {
    preset: 'ice-blue',
    lcdBg: '#a6bcc4',
    ink: '#101b22',
    accent1: '#c23636',
    accent2: '#2d7fc1',
    accent3: '#d8e3e8',
    accent4: '#c8b074',
  },
  'night-stealth': {
    preset: 'night-stealth',
    lcdBg: '#838e80',
    ink: '#0d120c',
    accent1: '#a82824',
    accent2: '#4a7ba3',
    accent3: '#aeb8ac',
    accent4: '#b89f68',
  },
};

export function parseSetProgression(sets: number, weightSpec: string, repsSpec: string): SetSpec[] {
  const cleanWeight = weightSpec.replace(/\s*\(.*?\)\s*/g, '').replace(/kg/gi, '').trim();
  const cleanReps = repsSpec.trim();

  const wParts =
    cleanWeight.includes('-') && /^\d/.test(cleanWeight)
      ? cleanWeight.split('-').map((s) => s.trim()).filter(Boolean)
      : [weightSpec.trim()];

  const rParts =
    cleanReps.includes('-') && /^\d+(-\d+){2,}$/.test(cleanReps)
      ? cleanReps.split('-').map((s) => s.trim()).filter(Boolean)
      : [cleanReps];

  const count = Math.max(1, sets);
  const result: SetSpec[] = [];
  for (let i = 0; i < count; i++) {
    const wRaw = wParts[Math.min(i, wParts.length - 1)] || weightSpec;
    const wFormatted = /^\d+(\.\d+)?$/.test(wRaw) ? `${wRaw}KG` : wRaw.toUpperCase();
    const rFormatted = rParts[Math.min(i, rParts.length - 1)] || cleanReps;
    result.push({
      setNumber: i + 1,
      weight: wFormatted,
      reps: rFormatted,
    });
  }
  return result;
}

export const DEFAULT_TEMPLATES: WorkoutTemplate[] = [
  {
    id: 'push',
    title: '01 PUSH [BRUST / SCHULTER / BIZEPS]',
    shortTitle: 'PUSH',
    subtitle: 'BRUST · SCHULTER · BIZEPS',
    muscleWeights: {
      chest: 1.0,
      shoulders: 1.0,
      triceps: 0.5,
      biceps: 0.35,
    },
    extraMuscleOptions: ['biceps', 'triceps', 'core'],
    exercises: [
      {
        id: 'push-1',
        name: 'BANKDRUECKEN',
        sets: 3,
        reps: '12-10-8',
        weight: '60-70-80 (MAX 90)',
        setPlan: parseSetProgression(3, '60-70-80', '12-10-8'),
        tag: 'fest',
        note: 'MAX 90 KG',
      },
      {
        id: 'push-2',
        name: 'SCHULTERDRUECKEN',
        sets: 3,
        reps: '10-12-7',
        weight: '20-24-26',
        setPlan: parseSetProgression(3, '20-24-26', '10-12-7'),
        tag: 'fest',
        note: 'AM ENDE MIT HILFE',
      },
      {
        id: 'push-3',
        name: 'BUTTERFLY',
        sets: 3,
        reps: '20-10-13',
        weight: '60-85-75',
        setPlan: parseSetProgression(3, '60-85-75', '20-10-13'),
        tag: 'fest',
      },
      {
        id: 'push-4',
        name: 'EINARM. REVERSE BUTTERFLY',
        altName: 'SEITHEBEN KABELTURM',
        useAlt: false,
        sets: 3,
        reps: '12',
        weight: '30-40-35',
        setPlan: parseSetProgression(3, '30-40-35', '12'),
        tag: 'variante',
      },
      {
        id: 'push-5',
        name: 'BIZEPSCURLS',
        sets: 3,
        reps: '12',
        weight: '18-20',
        setPlan: parseSetProgression(3, '18-20-20', '12'),
        tag: 'optional',
      },
      {
        id: 'push-6',
        name: 'LIEGESTUETZE',
        sets: 2,
        reps: '25',
        weight: 'BW',
        setPlan: parseSetProgression(2, 'BW', '25'),
        tag: 'optional',
      },
    ],
  },
  {
    id: 'pull',
    title: '02 PULL [RUECKEN / TRIZEPS]',
    shortTitle: 'PULL',
    subtitle: 'RUECKEN · TRIZEPS · NACKEN',
    muscleWeights: {
      back: 1.0,
      triceps: 1.0,
      biceps: 0.6,
      posterior_legs: 0.35,
    },
    extraMuscleOptions: ['triceps', 'biceps', 'core'],
    exercises: [
      {
        id: 'pull-1',
        name: 'KLIMMZUEGE',
        sets: 3,
        reps: '11-9-7',
        weight: 'BW',
        setPlan: parseSetProgression(3, 'BW', '11-9-7'),
        tag: 'fest',
      },
      {
        id: 'pull-2',
        name: 'FRENCH PRESS KH SITZEND',
        sets: 3,
        reps: '15-12-10',
        weight: '30-32-34',
        setPlan: parseSetProgression(3, '30-32-34', '15-12-10'),
        tag: 'fest',
      },
      {
        id: 'pull-3',
        name: 'HYPEREXTENSIONS GEWICHT',
        sets: 3,
        reps: '15',
        weight: '15-25-25',
        setPlan: parseSetProgression(3, '15-25-25', '15'),
        tag: 'fest',
      },
      {
        id: 'pull-4',
        name: 'KABELRUDERN ENG SITZEND',
        sets: 3,
        reps: '11-8-9',
        weight: '60-85-80',
        setPlan: parseSetProgression(3, '60-85-80', '11-8-9'),
        tag: 'fest',
      },
      {
        id: 'pull-5',
        name: 'HAMMERCURLS',
        sets: 3,
        reps: '15-12-10',
        weight: '20-22-18',
        setPlan: parseSetProgression(3, '20-22-18', '15-12-10'),
        tag: 'supersatz',
        note: 'SUPERSATZ MIT SHRUGS',
      },
      {
        id: 'pull-6',
        name: 'SHRUGS',
        sets: 3,
        reps: '10-15',
        weight: '28-30',
        setPlan: parseSetProgression(3, '28-30-30', '10-15'),
        tag: 'supersatz',
        note: 'SUPERSATZ MIT HAMMERCURLS',
      },
    ],
  },
  {
    id: 'legs',
    title: '03 BEINE [QUADS / HAMS / GLUTES]',
    shortTitle: 'BEINE',
    subtitle: 'QUADS · HAMS · GLUTES',
    muscleWeights: {
      quads: 1.0,
      posterior_legs: 1.0,
      core: 0.3,
    },
    extraMuscleOptions: ['calves', 'core'],
    exercises: [
      {
        id: 'legs-1',
        name: 'KNIEBEUGEN LANGHANTEL',
        sets: 4,
        reps: '10',
        weight: '60-80-90-90',
        setPlan: parseSetProgression(4, '60-80-90-90', '10'),
        tag: 'fest',
      },
      {
        id: 'legs-2',
        name: 'RUMAEN. KREUZHEBEN (RDL)',
        sets: 3,
        reps: '12',
        weight: '60-80-90',
        setPlan: parseSetProgression(3, '60-80-90', '12'),
        tag: 'fest',
      },
      {
        id: 'legs-3',
        name: 'ADDUKTOREN-MASCHINE',
        sets: 3,
        reps: '20-20-18',
        weight: '105',
        setPlan: parseSetProgression(3, '105', '20-20-18'),
        tag: 'fest',
      },
      {
        id: 'legs-4',
        name: 'ABDUKTOREN-MASCHINE',
        sets: 3,
        reps: '20-20-20',
        weight: '105',
        setPlan: parseSetProgression(3, '105', '20-20-20'),
        tag: 'fest',
      },
      {
        id: 'legs-5',
        name: 'BEINSTRECKER',
        sets: 3,
        reps: '15-15-11',
        weight: '100-120-135',
        setPlan: parseSetProgression(3, '100-120-135', '15-15-11'),
        tag: 'fest',
      },
    ],
  },
  {
    id: 'arms_core',
    title: '04 ARME & CORE',
    shortTitle: 'ARME/CORE',
    subtitle: 'CORE · TRIZEPS · BIZEPS',
    muscleWeights: {
      core: 1.0,
      triceps: 1.0,
      biceps: 1.0,
    },
    extraMuscleOptions: ['calves', 'shoulders'],
    exercises: [
      {
        id: 'arms-1',
        name: 'DRAGON FLAGS',
        sets: 3,
        reps: '15',
        weight: 'BW',
        setPlan: parseSetProgression(3, 'BW', '15'),
        tag: 'fest',
      },
      {
        id: 'arms-2',
        name: 'TRIZEPSDRUECKEN SEIL',
        sets: 3,
        reps: '10-9-8',
        weight: '45-55-55',
        setPlan: parseSetProgression(3, '45-55-55', '10-9-8'),
        tag: 'fest',
      },
      {
        id: 'arms-3',
        name: 'SCHRAEGE CRUNCHES GEW.',
        sets: 3,
        reps: '12',
        weight: '20',
        setPlan: parseSetProgression(3, '20', '12'),
        tag: 'fest',
      },
      {
        id: 'arms-4',
        name: 'HAMMERCURLS',
        sets: 3,
        reps: '12',
        weight: '20',
        setPlan: parseSetProgression(3, '20', '12'),
        tag: 'fest',
      },
      {
        id: 'arms-5',
        name: 'BIZEPSCURLS (EZ 30KG)',
        altName: 'BIZEPSCURLS (KH 18KG/S)',
        useAlt: false,
        sets: 3,
        reps: '15',
        weight: 'EZ 30KG / KH 18KG',
        setPlan: parseSetProgression(3, 'EZ 30KG', '15'),
        tag: 'variante',
      },
      {
        id: 'arms-6',
        name: 'PLANKS',
        sets: 3,
        reps: '2-4MIN',
        weight: 'BW',
        setPlan: parseSetProgression(3, 'BW', '2-4MIN'),
        tag: 'fest',
        note: 'PR: 10:27 MIN',
      },
    ],
  },
];

export const DEFAULT_FOOD_SOURCES: FoodSourceItem[] = [
  { id: 'f-soja', name: 'SOJAGRANULAT', category: 'protein', kcalPer100g: 330, proteinPer100g: 50, carbsPer100g: 14, fatPer100g: 2 },
  { id: 'f-jog', name: 'SOJAJOGHURT', category: 'protein', kcalPer100g: 50, proteinPer100g: 4.5, carbsPer100g: 2, fatPer100g: 2.3 },
  { id: 'f-shake', name: 'PROTEIN-SHAKE', category: 'protein', kcalPer100g: 370, proteinPer100g: 78, carbsPer100g: 5, fatPer100g: 4 },
  { id: 'f-kart', name: 'KARTOFFELN', category: 'carbs', kcalPer100g: 77, proteinPer100g: 2, carbsPer100g: 17, fatPer100g: 0.1 },
  { id: 'f-lins', name: 'LINSEN (GEKOCHT)', category: 'carbs', kcalPer100g: 116, proteinPer100g: 9, carbsPer100g: 20, fatPer100g: 0.4 },
  { id: 'f-hafer', name: 'HAFERFLOCKEN', category: 'carbs', kcalPer100g: 372, proteinPer100g: 13.5, carbsPer100g: 59, fatPer100g: 7 },
  { id: 'f-wal', name: 'WALNUESSE', category: 'fat', kcalPer100g: 654, proteinPer100g: 15, carbsPer100g: 14, fatPer100g: 65 },
  { id: 'f-lein', name: 'LEINSAMEN', category: 'fat', kcalPer100g: 534, proteinPer100g: 18, carbsPer100g: 29, fatPer100g: 42 },
  { id: 'f-oel', name: 'OLIVENOEL', category: 'fat', kcalPer100g: 884, proteinPer100g: 0, carbsPer100g: 0, fatPer100g: 100 },
];

export const HISTORICAL_30D_AVG = {
  kcal: 2178,
  protein: 180,
  carbs: 200,
  fat: 56,
};

export function getTodayISO(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const DEFAULT_MUSCLE_TARGETS: Record<MuscleGroup, number> = {
  chest: 2.0,
  shoulders: 2.0,
  back: 2.0,
  quads: 2.0,
  posterior_legs: 2.0,
  calves: 2.0,
  biceps: 2.0,
  triceps: 2.0,
  core: 2.0,
};

export function createInitialState(): AppState {
  const nowIso = new Date().toISOString();
  return {
    templates: structuredClone(DEFAULT_TEMPLATES),
    muscleTargets: { ...DEFAULT_MUSCLE_TARGETS },
    workoutHistory: [],
    meals: [],
    caffeineLogs: [],
    alcoholLogs: [],
    alcoholStartAt: nowIso,
    disciplineLogs: [],
    disciplineStartAt: nowIso,
    vitaminDLogs: [],
    sleepLogs: [],
    health: {
      date: getTodayISO(),
      steps: 0,
      activeKcal: 0,
      sleepHours: 0,
      cardioMinutes: 0,
      activities: [],
    },
    targets: {
      kcal: 2100,
      protein: 200,
      carbs: 200,
      fat: 47,
      addActiveKcalBonus: false,
    },
    bodyWeightKg: 88,
    uiStyle: 'tactical',
    casioTheme: { ...CASIO_THEME_PRESETS['classic-olive'] },
    theme: { ...THEME_PRESETS['night-red'] },
    savedCustomTheme: null,
    hideNutrition: false,
    manualMode: false,
    cloudSync: {
      enabled: false,
      gistId: '',
      token: '',
    },
    foodSources: structuredClone(DEFAULT_FOOD_SOURCES),
    gymTime: '17:30',
    isRestDay: false,
    selectedWorkoutId: null,
    checkedExercises: {},
    checkedExtraMuscles: [],
  };
}
