import type {
  DailyMealPlanResult,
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

export interface MealPlanInput {
  nowMinutes: number;
  gymMinutes: number | null;
  isRestDay: boolean;
  mealsToday: MealEntry[];
  targets: MacroTargets;
  activeKcalToday?: number;
  selectedWorkoutTitle?: string;
  selectedWorkoutId?: string;
}

interface RawSlot {
  id: string;
  minutes: number;
  endMinutes?: number;
  title: string;
  type: PlannedMealSlot['type'];
  kcalShare: number;
  proteinShare: number;
  carbsShare: number;
  fatShare: number;
  suggestion: string;
}

export function buildDailyMealPlan(input: MealPlanInput): DailyMealPlanResult {
  const {
    nowMinutes,
    gymMinutes,
    isRestDay,
    mealsToday,
    targets,
    activeKcalToday = 0,
    selectedWorkoutTitle = 'Training',
    selectedWorkoutId = 'push',
  } = input;

  // Optional active kcal bonus (adds 50% of active kcal above 300 baseline)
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
    const recentSolidPreMeal = sortedMeals.some((m) => {
      const t = parseHHMM(m.time);
      return m.kcal >= 400 && t >= gymMinutes - 190 && t <= gymMinutes - 45;
    });

    if (!hasEatenToday && minsToGym > 0 && minsToGym <= 80) {
      urgentBanner = {
        level: 'urgent',
        title: `Gym in ${minsToGym} Min. auf nüchternen Magen!`,
        message:
          'Iss jetzt sofort 35–50 g schnelle Carbs + leichtes Protein (z. B. Banane + Whey oder Reiswaffeln mit Honig), möglichst wenig Fett.',
      };
    } else if (!hasEatenToday && minsToGym > 80) {
      urgentBanner = {
        level: 'info',
        title: 'Heute noch nichts gegessen (0 kcal)',
        message: `Dein Essens-Zeitplan wurde automatisch rückwärts von deiner Gym-Zeit (${formatHHMM(gymMinutes)} Uhr) geplant.`,
      };
    } else if (recentSolidPreMeal && minsToGym > 0) {
      urgentBanner = {
        level: 'good',
        title: 'Pre-Workout-Fenster bereits gut abgedeckt',
        message: `Deine Mahlzeit um ${lastMeal?.time} Uhr liefert dir Energie fürs Gym um ${formatHHMM(gymMinutes)} Uhr.`,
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
        title: `Letzte Mahlzeit über 4 Std. her`,
        message:
          'Schnapp dir jetzt noch schnell eine Banane, Datteln oder einen Shake vor dem Training.',
      };
    }
  } else if (!hasEatenToday) {
    urgentBanner = {
      level: 'info',
      title: 'Ruhetag – Fokus auf Protein & Regeneration',
      message: 'Heute noch 0 kcal erfasst. Verteile dein Protein entspannt auf 2–3 Mahlzeiten.',
    };
  }

  const timeline: PlannedMealSlot[] = sortedMeals.map((m) => ({
    id: `eaten-${m.id}`,
    time: m.time,
    title: m.label || 'Gegessene Mahlzeit',
    type: 'eaten',
    kcal: Math.round(m.kcal),
    protein: Math.round(m.protein),
    carbs: Math.round(m.carbs),
    fat: Math.round(m.fat),
    suggestion: m.source === 'apple_health' ? 'Aus Apple Health / Yazio synchronisiert' : 'Manuell eingetragen',
  }));

  const rawSlots: RawSlot[] = [];
  const isHeavyDay = selectedWorkoutId === 'legs' || selectedWorkoutId === 'pull' || selectedWorkoutId === 'push';

  if (!isRestDay && gymMinutes !== null) {
    const minsToGym = gymMinutes - nowMinutes;
    const recentSolidPreMeal = sortedMeals.some((m) => {
      const t = parseHHMM(m.time);
      return m.kcal >= 450 && t >= gymMinutes - 180 && t <= gymMinutes - 45;
    });

    if (minsToGym >= 330 && remaining.kcal >= 1100) {
      rawSlots.push({
        id: 'plan-base',
        minutes: nowMinutes + 45,
        title: nowMinutes < 11 * 60 ? 'Frühstück / Basis-Mahlzeit' : 'Mittagessen / Basis',
        type: 'meal',
        kcalShare: 0.28,
        proteinShare: 0.28,
        carbsShare: 0.25,
        fatShare: 0.35,
        suggestion: 'Haferflocken + Skyr/Whey + Beeren oder Eier + Vollkornbrot',
      });
    }

    if (minsToGym >= 200 && !recentSolidPreMeal && remaining.kcal >= 400) {
      rawSlots.push({
        id: 'plan-pre-main',
        minutes: gymMinutes - 150,
        title: 'Pre-Workout Hauptmahlzeit',
        type: 'pre_meal',
        kcalShare: 0.34,
        proteinShare: 0.3,
        carbsShare: 0.38,
        fatShare: 0.22,
        suggestion: isHeavyDay
          ? 'Reis/Pasta + Hähnchen/Tofu + wenig Öl (gut verdaulich für Power)'
          : 'Reis + mageres Protein + Gemüse, moderates Fett',
      });
      if (remaining.kcal >= 700) {
        rawSlots.push({
          id: 'plan-pre-snack',
          minutes: gymMinutes - 45,
          title: 'Pre-Workout Snack (Quick Carbs)',
          type: 'pre_snack',
          kcalShare: 0.12,
          proteinShare: 0.08,
          carbsShare: 0.18,
          fatShare: 0.04,
          suggestion: '1–2 Bananen oder Reiswaffeln + Honig + Prise Salz & Wasser',
        });
      }
    } else if (minsToGym >= 85 && !recentSolidPreMeal && remaining.kcal >= 250) {
      rawSlots.push({
        id: 'plan-pre-light',
        minutes: Math.max(nowMinutes + 10, gymMinutes - 105),
        title: 'Leichte Pre-Workout Mahlzeit',
        type: 'pre_meal',
        kcalShare: 0.3,
        proteinShare: 0.25,
        carbsShare: 0.38,
        fatShare: 0.12,
        suggestion: 'Reispudding / Toast + Whey oder Skyr + Banane (fettarm, liegt nicht schwer)',
      });
    } else if (
      minsToGym >= 15 &&
      !recentSolidPreMeal &&
      (!hasEatenToday || (lastMealMinutes !== null && nowMinutes - lastMealMinutes > 210)) &&
      remaining.kcal >= 150
    ) {
      rawSlots.push({
        id: 'plan-pre-urgent',
        minutes: nowMinutes + 5,
        title: 'Sofortiger Pre-Gym Booster',
        type: 'urgent_pre',
        kcalShare: 0.16,
        proteinShare: 0.15,
        carbsShare: 0.24,
        fatShare: 0.03,
        suggestion: 'Banane / 3 Reiswaffeln + Honig + Whey-Shake mit Wasser',
      });
    }

    // Gym slot
    timeline.push({
      id: 'slot-gym',
      time: formatHHMM(gymMinutes),
      endTime: formatHHMM(gymMinutes + 75),
      title: `Gym: ${selectedWorkoutTitle}`,
      type: 'gym',
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      suggestion: '750–1000 ml Wasser + Elektrolyte während dem Training',
    });

    const postMinutes = minsToGym < -60 ? Math.max(nowMinutes + 15, gymMinutes + 90) : gymMinutes + 95;
    if (remaining.kcal >= 200) {
      const hasRoomForDinner = postMinutes + 165 <= 1320 && remaining.kcal >= 900;
      rawSlots.push({
        id: 'plan-post',
        minutes: Math.min(1320, postMinutes),
        title: 'Post-Workout Mahlzeit',
        type: 'post_meal',
        kcalShare: hasRoomForDinner ? 0.38 : 0.6,
        proteinShare: hasRoomForDinner ? 0.42 : 0.6,
        carbsShare: hasRoomForDinner ? 0.44 : 0.6,
        fatShare: hasRoomForDinner ? 0.28 : 0.5,
        suggestion: 'Viel Protein + komplexe Carbs (z. B. Hähnchen/Lachs + Reis/Kartoffeln)',
      });

      if (hasRoomForDinner) {
        rawSlots.push({
          id: 'plan-dinner',
          minutes: Math.min(1320, postMinutes + 180),
          title: 'Abendessen / Tagesabschluss',
          type: 'meal',
          kcalShare: 0.25,
          proteinShare: 0.28,
          carbsShare: 0.18,
          fatShare: 0.38,
          suggestion: 'Magerquark / Skyr Bowl + Nüsse oder Eier-Omelett für Nacht-Protein',
        });
      }
    }
  } else if (remaining.kcal >= 150) {
    // Rest day distribution
    const endDay = Math.max(nowMinutes + 120, 20 * 60 + 30);
    const span = Math.max(60, endDay - (nowMinutes + 30));
    const mealCount = remaining.kcal >= 1400 && span >= 300 ? 3 : remaining.kcal >= 650 && span >= 150 ? 2 : 1;
    const labels =
      mealCount === 3
        ? ['Nächste Mahlzeit', 'Nachmittags-Meal', 'Abendessen']
        : mealCount === 2
          ? ['Nächste Hauptmahlzeit', 'Abendessen']
          : ['Rest-Mahlzeit heute'];

    for (let i = 0; i < mealCount; i++) {
      const t = nowMinutes + 30 + Math.round((span / Math.max(1, mealCount - 1)) * i);
      rawSlots.push({
        id: `rest-${i}`,
        minutes: mealCount === 1 ? nowMinutes + 45 : Math.min(1300, t),
        title: labels[i],
        type: 'meal',
        kcalShare: 1 / mealCount,
        proteinShare: 1 / mealCount,
        carbsShare: 1 / mealCount,
        fatShare: 1 / mealCount,
        suggestion: 'Ausgewogen: Proteinquelle + Gemüse + komplexe Carbs/gesunde Fette',
      });
    }
  }

  // Normalize shares so planned meal slots sum accurately to remaining macros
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
        suggestion: slot.suggestion,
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
