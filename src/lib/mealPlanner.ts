import { DEFAULT_FOOD_SOURCES } from '../data/defaultPlan';
import type {
  DailyMealPlanResult,
  FoodSourceItem,
  MacroTargets,
  MealEntry,
  PlannedMealSlot,
} from '../types';

export function parseHHMM(str: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((str || '').trim());
  if (!m) return 17 * 60 + 30;
  return Math.min(23 * 60 + 59, Math.max(0, Number(m[1]) * 60 + Number(m[2])));
}

export function formatHHMM(totalMinutes: number): string {
  const clamped = Math.min(23 * 60 + 55, Math.max(0, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const FASTING_BREAK_MINUTES = 14 * 60;
const NIGHT_CUTOFF_MINUTES = 22 * 60; // Strict 22:00 cutoff: never eat after 22:00

export interface MealPlanInput {
  nowMinutes: number;
  gymMinutes: number | null;
  isRestDay: boolean;
  mealsToday: MealEntry[];
  targets: MacroTargets;
  foodSources?: FoodSourceItem[];
  activeKcalToday?: number;
  selectedWorkoutTitle?: string;
  selectedWorkoutId?: string;
}

interface RawSlot {
  id: string;
  minutes: number;
  title: string;
  type: PlannedMealSlot['type'];
  kcalShare: number;
  proteinShare: number;
  carbsShare: number;
  fatShare: number;
  foodStyle: 'pre' | 'post' | 'late';
}

function buildFoodSuggestion(
  style: 'pre' | 'post' | 'late',
  targetP: number,
  targetC: number,
  targetF: number,
  sources: FoodSourceItem[]
): string {
  const list = sources.length > 0 ? sources : DEFAULT_FOOD_SOURCES;
  const proteins = list.filter((f) => f.category === 'protein');
  const carbs = list.filter((f) => f.category === 'carbs');
  const fats = list.filter((f) => f.category === 'fat');

  const pItem =
    style === 'late' && proteins.length > 1
      ? proteins[1]
      : proteins[0] || DEFAULT_FOOD_SOURCES[0];
  const cItem =
    style === 'post' && carbs.length > 1
      ? carbs[0]
      : style === 'late' && carbs.length > 2
        ? carbs[2]
        : carbs[0] || DEFAULT_FOOD_SOURCES[3];
  const fItem = fats[0] || DEFAULT_FOOD_SOURCES[6];

  const parts: string[] = [];

  if (pItem && pItem.proteinPer100g > 0 && targetP > 0) {
    const grams = Math.min(450, Math.max(25, Math.round(((targetP * 0.85) / pItem.proteinPer100g) * 100 / 5) * 5));
    parts.push(`${grams}G ${pItem.name}`);
  }
  if (cItem && cItem.carbsPer100g > 0 && targetC > 10) {
    const grams = Math.min(600, Math.max(30, Math.round(((targetC * 0.8) / cItem.carbsPer100g) * 100 / 5) * 5));
    parts.push(`${grams}G ${cItem.name}`);
  }
  if (style !== 'pre' && fItem && fItem.fatPer100g > 0 && targetF >= 10) {
    const grams = Math.min(60, Math.max(5, Math.round(((targetF * 0.6) / fItem.fatPer100g) * 100 / 5) * 5));
    parts.push(`${grams}G ${fItem.name}`);
  }

  return parts.length > 0 ? parts.join(' + ') : 'SOJAGRANULAT + KARTOFFELN';
}

export function buildDailyMealPlan(input: MealPlanInput): DailyMealPlanResult {
  const {
    nowMinutes,
    gymMinutes,
    isRestDay,
    mealsToday,
    targets,
    foodSources = DEFAULT_FOOD_SOURCES,
    activeKcalToday = 0,
    selectedWorkoutTitle = 'SESSION',
  } = input;

  const bonusKcal =
    targets.addActiveKcalBonus && activeKcalToday > 300
      ? Math.round((activeKcalToday - 300) * 0.5)
      : 0;
  const bonusCarbs = Math.round((bonusKcal * 0.75) / 4);
  const bonusFat = Math.round((bonusKcal * 0.25) / 9);

  const effectiveTargets = {
    kcal: targets.kcal + bonusKcal,
    protein: targets.protein,
    carbs: targets.carbs + bonusCarbs,
    fat: targets.fat + bonusFat,
  };

  const sortedMeals = [...mealsToday].sort((a, b) => parseHHMM(a.time) - parseHHMM(b.time));

  const eaten = sortedMeals.reduce(
    (acc, m) => ({
      kcal: acc.kcal + Math.round(m.kcal || 0),
      protein: acc.protein + Math.round(m.protein || 0),
      carbs: acc.carbs + Math.round(m.carbs || 0),
      fat: acc.fat + Math.round(m.fat || 0),
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  );

  const remaining = {
    kcal: Math.max(0, effectiveTargets.kcal - eaten.kcal),
    protein: Math.max(0, effectiveTargets.protein - eaten.protein),
    carbs: Math.max(0, effectiveTargets.carbs - eaten.carbs),
    fat: Math.max(0, effectiveTargets.fat - eaten.fat),
  };

  const hasEatenToday = sortedMeals.length > 0 && eaten.kcal >= 80;
  const lastMeal = sortedMeals.length > 0 ? sortedMeals[sortedMeals.length - 1] : null;
  const lastMealMinutes = lastMeal ? parseHHMM(lastMeal.time) : null;

  let urgentBanner: DailyMealPlanResult['urgentBanner'] = null;

  if (!isRestDay && gymMinutes !== null) {
    const minsToGym = gymMinutes - nowMinutes;
    const preWindowStart = Math.max(nowMinutes + 5, gymMinutes - 60);
    const recentSolidPreMeal = sortedMeals.some((m) => {
      const t = parseHHMM(m.time);
      return m.kcal >= 300 && t >= gymMinutes - 180 && t <= gymMinutes - 30;
    });

    if (!hasEatenToday && minsToGym > 0 && minsToGym <= 75) {
      urgentBanner = {
        level: 'urgent',
        title: `DEPLOY IN ${minsToGym} MIN // PRE-FUEL JETZT`,
        message: `FASTEN BRECHEN: JETZT PROTEIN + CARBS FUER GYM-ENERGIE (START ${formatHHMM(gymMinutes)}).`,
      };
    } else if (!hasEatenToday && minsToGym > 75) {
      urgentBanner = {
        level: 'info',
        title: `MAX-FASTING BIS ${formatHHMM(preWindowStart)}`,
        message: `FASTEN SO LANGE WIE MOEGLICH // PRE-GYM RATION 60 MIN VOR DEPLOY (${formatHHMM(gymMinutes)}).`,
      };
    } else if (recentSolidPreMeal && minsToGym > 0) {
      urgentBanner = {
        level: 'good',
        title: 'PRE-WINDOW GELADEN',
        message: `RATION UM ${lastMeal?.time} DECKT STARTZEIT ${formatHHMM(gymMinutes)} AB.`,
      };
    } else if (
      hasEatenToday &&
      lastMealMinutes !== null &&
      minsToGym > 0 &&
      minsToGym <= 75 &&
      nowMinutes - lastMealMinutes > 240
    ) {
      urgentBanner = {
        level: 'urgent',
        title: 'LETZTE RATION > 4 STD. HER',
        message: 'JETZT NOCH PROTEIN + CARBS VOR DEM GYM.',
      };
    }
  } else if (!hasEatenToday) {
    urgentBanner = {
      level: 'info',
      title: nowMinutes < FASTING_BREAK_MINUTES ? 'REST DAY // FASTEN BIS 14:00' : 'REST DAY // RECOVERY',
      message: 'ERSTE RATION AB 14:00 // PROTEIN AUF 2-3 FENSTER VERTEILEN.',
    };
  }

  const timeline: PlannedMealSlot[] = sortedMeals.map((m) => ({
    id: `eaten-${m.id}`,
    time: m.time,
    title: m.label || 'SYNCED RATION',
    type: 'eaten',
    kcal: Math.round(m.kcal),
    protein: Math.round(m.protein),
    carbs: Math.round(m.carbs),
    fat: Math.round(m.fat),
    suggestion: 'AUTO-SYNC VIA YAZIO / APPLE HEALTH',
  }));

  const rawSlots: RawSlot[] = [];

  if (!isRestDay && gymMinutes !== null) {
    const minsToGym = gymMinutes - nowMinutes;
    const recentSolidPreMeal = sortedMeals.some((m) => {
      const t = parseHHMM(m.time);
      return m.kcal >= 300 && t >= gymMinutes - 180 && t <= gymMinutes - 30;
    });

    // MAX-FASTING PRE-GYM RULE: Break fast 60 min before gym (e.g. 16:00 for 17:00 gym) with Protein + Carbs!
    if (minsToGym >= 15 && !recentSolidPreMeal && remaining.kcal >= 200) {
      const preMins = minsToGym <= 70 ? nowMinutes + 5 : gymMinutes - 60;
      rawSlots.push({
        id: 'plan-pre-gym',
        minutes: preMins,
        title: 'PRE-OPS [FASTEN BRECHEN]',
        type: minsToGym <= 70 ? 'urgent_pre' : 'pre_meal',
        kcalShare: 0.32,
        proteinShare: 0.34,
        carbsShare: 0.4,
        fatShare: 0.14,
        foodStyle: 'pre',
      });
    }

    timeline.push({
      id: 'slot-gym',
      time: formatHHMM(gymMinutes),
      endTime: formatHHMM(gymMinutes + 75),
      title: `OPS WINDOW: ${selectedWorkoutTitle}`,
      type: 'gym',
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      suggestion: '750-1000 ML WASSER + ELEKTROLYTE',
    });

    const postMinutes = minsToGym < -60 ? Math.max(nowMinutes + 15, gymMinutes + 90) : gymMinutes + 90;
    if (postMinutes >= NIGHT_CUTOFF_MINUTES) {
      // Strict 22:00 cutoff: never eat after 22:00 — shift remaining macros to tomorrow
      timeline.push({
        id: 'cutoff-2200',
        time: '22:00',
        title: 'CUTOFF 22:00 // NICHTS MEHR ESSEN',
        type: 'meal',
        kcal: 0,
        protein: 0,
        carbs: 0,
        fat: 0,
        suggestion: 'KEIN POST-WORKOUT NACH 22:00 // REST-MAKROS AUF MORGEN VERSCHIEBEN',
      });
    } else if (remaining.kcal >= 180) {
      const dinnerMinutes = postMinutes + 150;
      const hasRoomForDinner = dinnerMinutes < NIGHT_CUTOFF_MINUTES && remaining.kcal >= 800;
      rawSlots.push({
        id: 'plan-post',
        minutes: postMinutes,
        title: 'POST-OPS HAUPTRATION',
        type: 'post_meal',
        kcalShare: hasRoomForDinner ? 0.44 : 0.68,
        proteinShare: hasRoomForDinner ? 0.42 : 0.66,
        carbsShare: hasRoomForDinner ? 0.44 : 0.6,
        fatShare: hasRoomForDinner ? 0.46 : 0.86,
        foodStyle: 'post',
      });

      if (hasRoomForDinner) {
        rawSlots.push({
          id: 'plan-dinner',
          minutes: dinnerMinutes,
          title: 'LETZTE RATION [<22:00]',
          type: 'meal',
          kcalShare: 0.24,
          proteinShare: 0.24,
          carbsShare: 0.16,
          fatShare: 0.4,
          foodStyle: 'late',
        });
      }
    }
  } else if (nowMinutes >= NIGHT_CUTOFF_MINUTES) {
    timeline.push({
      id: 'cutoff-2200-rest',
      time: '22:00',
      title: 'CUTOFF 22:00 // NICHTS MEHR ESSEN',
      type: 'meal',
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      suggestion: 'ESSENSFENSTER GESCHLOSSEN // REST AUF MORGEN VERSCHIEBEN',
    });
  } else if (remaining.kcal >= 150) {
    const startRest = Math.max(nowMinutes + 15, FASTING_BREAK_MINUTES);
    const endDay = Math.min(NIGHT_CUTOFF_MINUTES - 30, Math.max(startRest + 120, 20 * 60 + 30));
    const span = Math.max(60, endDay - startRest);
    const mealCount = remaining.kcal >= 1100 && span >= 210 ? 2 : 1;

    for (let i = 0; i < mealCount; i++) {
      const t = startRest + Math.round((span / Math.max(1, mealCount - 1)) * i);
      const clampedT = Math.min(NIGHT_CUTOFF_MINUTES - 15, t);
      rawSlots.push({
        id: `rest-${i}`,
        minutes: mealCount === 1 ? Math.min(NIGHT_CUTOFF_MINUTES - 15, startRest) : clampedT,
        title: mealCount === 1 ? 'REST-RATION' : i === 0 ? 'RATION 01 [14:00+]' : 'RATION 02 [<22:00]',
        type: 'meal',
        kcalShare: 1 / mealCount,
        proteinShare: 1 / mealCount,
        carbsShare: 1 / mealCount,
        fatShare: 1 / mealCount,
        foodStyle: i === 0 ? 'post' : 'late',
      });
    }
  }

  if (rawSlots.length > 0 && remaining.kcal > 0) {
    const sumK = rawSlots.reduce((s, r) => s + r.kcalShare, 0) || 1;
    const sumP = rawSlots.reduce((s, r) => s + r.proteinShare, 0) || 1;
    const sumC = rawSlots.reduce((s, r) => s + r.carbsShare, 0) || 1;
    const sumF = rawSlots.reduce((s, r) => s + r.fatShare, 0) || 1;

    let remK = remaining.kcal;
    let remP = remaining.protein;
    let remC = remaining.carbs;
    let remF = remaining.fat;

    rawSlots.forEach((slot, idx) => {
      const isLast = idx === rawSlots.length - 1;
      const kcal = isLast ? remK : Math.round((remaining.kcal * slot.kcalShare) / sumK);
      const protein = isLast ? remP : Math.round((remaining.protein * slot.proteinShare) / sumP);
      const carbs = isLast ? remC : Math.round((remaining.carbs * slot.carbsShare) / sumC);
      const fat = isLast ? remF : Math.round((remaining.fat * slot.fatShare) / sumF);

      remK = Math.max(0, remK - kcal);
      remP = Math.max(0, remP - protein);
      remC = Math.max(0, remC - carbs);
      remF = Math.max(0, remF - fat);

      timeline.push({
        id: slot.id,
        time: formatHHMM(slot.minutes),
        title: slot.title,
        type: slot.type,
        kcal,
        protein,
        carbs,
        fat,
        suggestion: buildFoodSuggestion(slot.foodStyle, protein, carbs, fat, foodSources),
      });
    });
  }

  timeline.sort((a, b) => parseHHMM(a.time) - parseHHMM(b.time));

  return {
    effectiveTargets,
    eaten,
    remaining,
    hasEatenToday,
    lastMealTime: lastMeal?.time ?? null,
    urgentBanner,
    timeline,
  };
}
