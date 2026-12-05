import { useEffect, useMemo, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  createInitialState,
  getTodayISO,
  HISTORICAL_30D_AVG,
  MUSCLE_META,
  THEME_PRESETS,
} from './data/defaultPlan';
import { recommendWorkouts } from './lib/workoutEngine';
import { buildDailyMealPlan, formatHHMM, parseHHMM } from './lib/mealPlanner';
import { buildDemoSyncPayload, parseHealthSyncPayload } from './lib/healthSync';
import { analyzeCaffeineAndSleep, computeStreak } from './lib/caffeineSleep';
import type {
  AppState,
  CaffeineEntry,
  MuscleGroup,
  SleepRecord,
  ThemeConfig,
} from './types';

const STORAGE_KEY = 'unit88_casio_v4';

type TabKey = 'ops' | 'train' | 'ration' | 'track' | 'setup';

function loadState(): AppState {
  const initial = createInitialState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return initial;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const today = getTodayISO();
    const health =
      parsed.health && parsed.health.date === today
        ? parsed.health
        : { ...initial.health, date: today };
    return {
      ...initial,
      ...parsed,
      templates:
        Array.isArray(parsed.templates) && parsed.templates.length > 0
          ? parsed.templates
          : initial.templates,
      caffeineLogs: Array.isArray(parsed.caffeineLogs) ? parsed.caffeineLogs : [],
      alcoholLogs: Array.isArray(parsed.alcoholLogs) ? parsed.alcoholLogs : [],
      disciplineLogs: Array.isArray(parsed.disciplineLogs) ? parsed.disciplineLogs : [],
      sleepLogs: Array.isArray(parsed.sleepLogs) ? parsed.sleepLogs : [],
      checkedExercises: parsed.checkedExercises || {},
      checkedExtraMuscles: Array.isArray(parsed.checkedExtraMuscles)
        ? parsed.checkedExtraMuscles
        : [],
      health,
      targets: { ...initial.targets, ...(parsed.targets || {}) },
      theme: { ...initial.theme, ...(parsed.theme || {}) },
    };
  } catch {
    return initial;
  }
}

function SegmentedBar({ value, max }: { value: number; max: number }) {
  const ratio = Math.min(1, Math.max(0, value / Math.max(1, max)));
  const lit = Math.round(ratio * 10);
  return (
    <div className="seg-bar">
      {Array.from({ length: 10 }).map((_, idx) => (
        <div key={idx} className={`seg ${idx < lit ? 'on' : ''}`} />
      ))}
    </div>
  );
}

const CAFFEINE_PRESETS = [
  { label: 'MONSTER WHITE', mg: 160 },
  { label: 'RED BULL SF', mg: 80 },
  { label: 'ESPRESSO', mg: 65 },
  { label: 'KAFFEE', mg: 95 },
  { label: 'BOOSTER', mg: 200 },
];

export default function App() {
  const [state, setState] = useState<AppState>(loadState);
  const [tab, setTab] = useState<TabKey>('ops');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  // Caffeine custom input
  const [caffMg, setCaffMg] = useState('');
  const [caffTime, setCaffTime] = useState(() =>
    formatHHMM(new Date().getHours() * 60 + new Date().getMinutes())
  );

  // Sync paste box
  const [syncInput, setSyncInput] = useState('');

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    window.clearTimeout((window as unknown as { __gcToast?: number }).__gcToast);
    (window as unknown as { __gcToast?: number }).__gcToast = window.setTimeout(
      () => setStatusMsg(null),
      3200
    );
  };

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--bg', state.theme.bg);
    root.style.setProperty('--panel', state.theme.panel);
    root.style.setProperty('--fg', state.theme.fg);
    root.style.setProperty('--dim', state.theme.dim);
    root.style.setProperty('--line', state.theme.line);
    root.style.setProperty('--font-size', `${state.theme.fontSizePx}px`);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', state.theme.bg);
  }, [state.theme]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const mergeSleepRecords = (existing: SleepRecord[], incoming: SleepRecord[]): SleepRecord[] => {
    const map = new Map<string, SleepRecord>();
    existing.forEach((r) => map.set(r.date, r));
    incoming.forEach((r) => map.set(r.date, r));
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  };

  const applySyncPayload = (raw: string) => {
    const parsed = parseHealthSyncPayload(raw, getTodayISO());
    if (!parsed) {
      flashStatus('ERR: SYNC-DATEN UNGUELTIG');
      return false;
    }
    setState((prev) => {
      const today = getTodayISO();
      const otherDaysMeals = prev.meals.filter((m) => m.date !== today);
      return {
        ...prev,
        meals: [...otherDaysMeals, ...parsed.meals],
        sleepLogs:
          parsed.sleepRecords.length > 0
            ? mergeSleepRecords(prev.sleepLogs, parsed.sleepRecords)
            : prev.sleepLogs,
        health: {
          ...prev.health,
          ...parsed.health,
          date: today,
        },
      };
    });
    flashStatus(`SYNC OK // ${parsed.summaryText}`);
    return true;
  };

  useEffect(() => {
    if (window.location.search.includes('sync=') || window.location.search.includes('data=')) {
      applySyncPayload(window.location.search);
      window.history.replaceState({}, '', window.location.pathname);
    }
    let handle: { remove: () => void } | null = null;
    CapApp.addListener('appUrlOpen', (event) => {
      if (event.url && event.url.includes('sync')) {
        applySyncPayload(event.url);
      }
    })
      .then((h) => {
        handle = h;
      })
      .catch(() => {});
    return () => {
      handle?.remove();
    };
  }, []);

  const todayISO = getTodayISO(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const engine = useMemo(
    () => recommendWorkouts(state.templates, state.workoutHistory, state.health, now),
    [state.templates, state.workoutHistory, state.health, now]
  );

  const topRec = engine.recommendations[0];
  const activeWorkoutId = state.selectedWorkoutId || topRec?.workout.id || 'push';
  const activeWorkout =
    state.templates.find((t) => t.id === activeWorkoutId) || state.templates[0];
  const activeRec =
    engine.recommendations.find((r) => r.workout.id === activeWorkout.id) || topRec;

  const mealsToday = useMemo(
    () => state.meals.filter((m) => m.date === todayISO),
    [state.meals, todayISO]
  );

  const mealPlan = useMemo(
    () =>
      buildDailyMealPlan({
        nowMinutes,
        gymMinutes: state.isRestDay ? null : parseHHMM(state.gymTime),
        isRestDay: state.isRestDay,
        mealsToday,
        targets: state.targets,
        activeKcalToday: state.health.activeKcal,
        selectedWorkoutTitle: activeWorkout.shortTitle,
        selectedWorkoutId: activeWorkout.id,
      }),
    [
      nowMinutes,
      state.isRestDay,
      state.gymTime,
      mealsToday,
      state.targets,
      state.health.activeKcal,
      activeWorkout.shortTitle,
      activeWorkout.id,
    ]
  );

  const trackData = useMemo(
    () => analyzeCaffeineAndSleep(state.caffeineLogs, state.sleepLogs, todayISO, nowMinutes),
    [state.caffeineLogs, state.sleepLogs, todayISO, nowMinutes]
  );

  // Live streaks for STIM, ETHANOL, PROTO-X (Durchzieh-Modus)
  const lastCaffIso = state.caffeineLogs[0]?.timestamp || null;
  const stimElapsed = computeStreak(lastCaffIso, state.alcoholStartAt, now);

  const lastAlcoholIso = state.alcoholLogs[0]?.timestamp || null;
  const alcoholStreak = computeStreak(lastAlcoholIso, state.alcoholStartAt, now);
  const alcoholGlassesToday = state.alcoholLogs
    .filter((a) => a.timestamp.slice(0, 10) === todayISO)
    .reduce((s, a) => s + a.glasses, 0);

  const lastDisciplineIso = state.disciplineLogs[0]?.timestamp || null;
  const disciplineStreak = computeStreak(lastDisciplineIso, state.disciplineStartAt, now);

  const todayCaffeineEntries = useMemo(
    () =>
      state.caffeineLogs
        .filter((c) => c.date === todayISO)
        .sort((a, b) => parseHHMM(b.time) - parseHHMM(a.time)),
    [state.caffeineLogs, todayISO]
  );

  const triggerHealthShortcut = () => {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIOS) {
      window.location.href = 'shortcuts://run-shortcut?name=GymCoach%20Sync';
    } else {
      setTab('setup');
      flashStatus('IOS-MODUS: STARTET KURZBEFEHL "GYMCOACH SYNC"');
    }
  };

  const logCaffeine = (mg: number, label: string, timeStr?: string) => {
    if (mg <= 0) return;
    const entry: CaffeineEntry = {
      id: `caf-${Date.now()}`,
      date: todayISO,
      time: timeStr || formatHHMM(nowMinutes),
      mg: Math.round(mg),
      label: label.toUpperCase(),
      timestamp: new Date().toISOString(),
    };
    setState((prev) => ({ ...prev, caffeineLogs: [entry, ...prev.caffeineLogs] }));
    flashStatus(`STIM +${entry.mg}MG [${entry.label}]`);
  };

  const handleCustomCaffeine = (e: React.FormEvent) => {
    e.preventDefault();
    const mg = Number(caffMg) || 0;
    if (mg <= 0) return;
    logCaffeine(mg, 'CUSTOM', caffTime || formatHHMM(nowMinutes));
    setCaffMg('');
  };

  const addAlcoholGlass = () => {
    setState((prev) => ({
      ...prev,
      alcoholLogs: [
        { id: `alc-${Date.now()}`, timestamp: new Date().toISOString(), glasses: 1 },
        ...prev.alcoholLogs,
      ],
    }));
    flashStatus('ETHANOL +1 GLAS // STREAK RESET -> 00D');
  };

  const removeLastAlcoholGlass = () => {
    if (state.alcoholLogs.length === 0) return;
    setState((prev) => ({
      ...prev,
      alcoholLogs: prev.alcoholLogs.slice(1),
    }));
    flashStatus('ETHANOL -1 GLAS (UNDO)');
  };

  const triggerDisciplineReset = () => {
    setState((prev) => ({
      ...prev,
      disciplineLogs: [
        { id: `dis-${Date.now()}`, timestamp: new Date().toISOString() },
        ...prev.disciplineLogs,
      ],
    }));
    flashStatus('PROTO-X LOGGED // STREAK RESET -> 00D');
  };

  const undoDisciplineReset = () => {
    if (state.disciplineLogs.length === 0) return;
    setState((prev) => ({
      ...prev,
      disciplineLogs: prev.disciplineLogs.slice(1),
    }));
    flashStatus('PROTO-X UNDO');
  };

  const toggleExerciseDone = (exId: string) => {
    setState((prev) => ({
      ...prev,
      checkedExercises: {
        ...prev.checkedExercises,
        [exId]: !prev.checkedExercises[exId],
      },
    }));
  };

  const toggleExtraMuscle = (m: MuscleGroup) => {
    setState((prev) => {
      const exists = prev.checkedExtraMuscles.includes(m);
      return {
        ...prev,
        checkedExtraMuscles: exists
          ? prev.checkedExtraMuscles.filter((x) => x !== m)
          : [...prev.checkedExtraMuscles, m],
      };
    });
  };

  const toggleVariant = (workoutId: string, exId: string) => {
    setState((prev) => ({
      ...prev,
      templates: prev.templates.map((t) =>
        t.id !== workoutId
          ? t
          : {
              ...t,
              exercises: t.exercises.map((ex) =>
                ex.id === exId ? { ...ex, useAlt: !ex.useAlt } : ex
              ),
            }
      ),
    }));
  };

  const completeActiveWorkout = () => {
    const doneIds = activeWorkout.exercises
      .filter((e) => state.checkedExercises[e.id])
      .map((e) => e.id);

    setState((prev) => ({
      ...prev,
      workoutHistory: [
        {
          id: `w-${Date.now()}`,
          workoutId: activeWorkout.id,
          workoutTitle: activeWorkout.shortTitle,
          completedAt: new Date().toISOString(),
          completedExercises: doneIds,
          extraMuscles: [...prev.checkedExtraMuscles],
        },
        ...prev.workoutHistory,
      ],
      selectedWorkoutId: null,
      checkedExercises: {},
      checkedExtraMuscles: [],
    }));
    flashStatus(`SESSION LOGGED: ${activeWorkout.shortTitle}`);
    setTab('ops');
  };

  const setThemePreset = (preset: Exclude<ThemeConfig['preset'], 'custom'>) => {
    setState((prev) => ({
      ...prev,
      theme: { ...THEME_PRESETS[preset], fontSizePx: prev.theme.fontSizePx },
    }));
  };

  const updateCustomColor = (key: 'bg' | 'panel' | 'fg' | 'dim' | 'line', value: string) => {
    setState((prev) => ({
      ...prev,
      theme: { ...prev.theme, preset: 'custom', [key]: value },
    }));
  };

  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const dayCode = now
    .toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })
    .toUpperCase();

  // Horizontal 30-min dial range: 06:00 (360) -> 23:00 (1380)
  const dialMin = 360;
  const dialMax = 1380;
  const currentGymMins = Math.min(
    dialMax,
    Math.max(dialMin, Math.round(parseHHMM(state.gymTime) / 30) * 30)
  );
  const dialSlots = Array.from({ length: (dialMax - dialMin) / 30 + 1 }, (_, i) => dialMin + i * 30);

  return (
    <div className="casio-shell">
      {/* Minimalist Watch Bezel Header — ZERO buttons, auto-sync runs in background */}
      <header className="watch-top">
        <div className="watch-top-row">
          <div>
            <div className="watch-brand">UNIT-88 // FIELD MONITOR</div>
            <div className="watch-clock">{timeStr}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="watch-brand">AUTO-SYNC</div>
            <div style={{ fontSize: '0.82em', color: 'var(--dim)' }}>
              {state.health.syncedAt ? 'ONLINE' : 'STANDBY'}
            </div>
          </div>
        </div>
        <div className="watch-meta">
          <span>{dayCode}</span>
          <span>BW:{state.bodyWeightKg}KG</span>
          <span>MODE:{tab.toUpperCase()}</span>
        </div>
      </header>

      {statusMsg && <div className="toast-bar">&gt; {statusMsg}</div>}

      {/* Compact Telemetry Strip */}
      <div className="lcd-grid-4">
        <div className="lcd-cell">
          <span className="lcd-lbl">STEPS</span>
          <span className="lcd-val">{state.health.steps > 0 ? state.health.steps : '---'}</span>
        </div>
        <div className="lcd-cell">
          <span className="lcd-lbl">SLP-3D</span>
          <span className="lcd-val">
            {trackData.sleepScoreAvg3d !== null ? trackData.sleepScoreAvg3d : '---'}
          </span>
        </div>
        <div className="lcd-cell">
          <span className="lcd-lbl">PROTO-X</span>
          <span className="lcd-val">{disciplineStreak.days}D</span>
        </div>
        <div className="lcd-cell">
          <span className="lcd-lbl">REM-KC</span>
          <span className="lcd-val">{mealPlan.remaining.kcal}</span>
        </div>
      </div>

      {/* ================= TAB 1: OPS ================= */}
      {tab === 'ops' && (
        <>
          <section className="module">
            <div className="module-head">
              <span>{engine.alreadyTrainedToday ? 'MISSION: COMPLETE' : 'NEXT DEPLOYMENT [2X/WK]'}</span>
              <span>
                [{engine.alreadyTrainedToday ? 'OK' : (activeRec?.status || 'GUT').toUpperCase()}]
              </span>
            </div>
            <div className="module-body">
              <div className="big-readout">{activeWorkout.title}</div>

              {engine.alreadyTrainedToday && (
                <div className="alert-box">
                  <div className="alert-title">EINHEIT HEUTE ABGESCHLOSSEN</div>
                  <div>{engine.alreadyTrainedToday.workoutTitle} GELOGGT // REGENERATION AKTIV</div>
                </div>
              )}

              <div className="reason-list">
                {(activeRec?.reasons || []).map((r, i) => (
                  <div key={i}>&gt; {r.toUpperCase()}</div>
                ))}
              </div>

              <div className="btn-row">
                {engine.recommendations.map((rec) => (
                  <button
                    key={rec.workout.id}
                    className={`c-btn ${!state.isRestDay && activeWorkout.id === rec.workout.id ? 'active' : ''}`}
                    onClick={() =>
                      setState((prev) => ({
                        ...prev,
                        isRestDay: false,
                        selectedWorkoutId: rec.workout.id,
                      }))
                    }
                  >
                    {rec.workout.shortTitle}
                  </button>
                ))}
                <button
                  className={`c-btn ${state.isRestDay ? 'active' : ''}`}
                  onClick={() => setState((prev) => ({ ...prev, isRestDay: true }))}
                >
                  REST
                </button>
              </div>

              {!state.isRestDay && (
                <button className="c-btn solid full" onClick={() => setTab('train')}>
                  CHECKLIST: {activeWorkout.shortTitle} [{activeWorkout.exercises.length}] &gt;
                </button>
              )}
            </div>
          </section>

          {/* RATION TIMING (Auto-Synced Only, 100% Vegan) */}
          <section className="module">
            <div className="module-head">
              <span>RATION TIMING // FUEL WINDOW</span>
              <span>VEGAN / AUTO</span>
            </div>
            <div className="module-body">
              <div className="dial-wrap">
                <div className="dial-readout-row">
                  <div>
                    <div className="dim-text">DEPLOY TIME [30M STEP]</div>
                    <div className="dial-time-big">
                      {state.isRestDay ? 'OFF // REST' : formatHHMM(currentGymMins)}
                    </div>
                  </div>
                  <button
                    className={`c-btn ${state.isRestDay ? 'active' : 'outline'}`}
                    onClick={() => setState((prev) => ({ ...prev, isRestDay: !prev.isRestDay }))}
                  >
                    {state.isRestDay ? 'GYM AN' : 'REST'}
                  </button>
                </div>

                <div className="dial-track-box">
                  <div className="dial-ticks">
                    {dialSlots.map((mins) => (
                      <div
                        key={mins}
                        className={`dial-tick ${mins % 120 === 0 ? 'major' : ''} ${
                          !state.isRestDay && mins === currentGymMins ? 'active' : ''
                        }`}
                      />
                    ))}
                  </div>
                  <input
                    type="range"
                    className="dial-range"
                    min={dialMin}
                    max={dialMax}
                    step={30}
                    value={currentGymMins}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setState((prev) => ({
                        ...prev,
                        isRestDay: false,
                        gymTime: formatHHMM(v),
                      }));
                    }}
                  />
                  <div className="dial-scale-labels">
                    <span>06:00</span>
                    <span>10:00</span>
                    <span>14:00</span>
                    <span>18:00</span>
                    <span>23:00</span>
                  </div>
                </div>
              </div>

              <div className="lcd-grid-4">
                {[
                  { lbl: 'KCAL', v: mealPlan.eaten.kcal, max: mealPlan.effectiveTargets.kcal },
                  { lbl: 'PROT', v: mealPlan.eaten.protein, max: mealPlan.effectiveTargets.protein },
                  { lbl: 'CARB', v: mealPlan.eaten.carbs, max: mealPlan.effectiveTargets.carbs },
                  { lbl: 'FAT', v: mealPlan.eaten.fat, max: mealPlan.effectiveTargets.fat },
                ].map((m) => (
                  <div key={m.lbl} className="lcd-cell">
                    <span className="lcd-lbl">{m.lbl}</span>
                    <span className="lcd-val">
                      {m.v}/{m.max}
                    </span>
                    <SegmentedBar value={m.v} max={m.max} />
                  </div>
                ))}
              </div>

              {mealPlan.urgentBanner && (
                <div
                  className={`alert-box ${mealPlan.urgentBanner.level === 'urgent' ? 'inverted' : ''}`}
                >
                  <div className="alert-title">
                    [{mealPlan.urgentBanner.level.toUpperCase()}] {mealPlan.urgentBanner.title}
                  </div>
                  <div>{mealPlan.urgentBanner.message}</div>
                </div>
              )}

              <div>
                {mealPlan.timeline.map((slot) => (
                  <div key={slot.id} className={`tl-row ${slot.type}`}>
                    <div className="tl-time">
                      {slot.time}
                      {slot.endTime ? <div className="dim-text">{slot.endTime}</div> : null}
                    </div>
                    <div>
                      <div className="tl-title">
                        {slot.type === 'eaten' ? '[SYNC] ' : slot.type === 'gym' ? '[OPS] ' : '[PLAN] '}
                        {slot.title}
                      </div>
                      {slot.type !== 'gym' && (
                        <div className="tl-macros">
                          {slot.kcal}KC | P:{slot.protein}G | C:{slot.carbs}G | F:{slot.fat}G
                        </div>
                      )}
                      <div className="tl-hint">{slot.suggestion}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </>
      )}

      {/* ================= TAB 2: TRAIN (SIMPLE CHECK-OFF ONLY + EXTRA MUSCLES) ================= */}
      {tab === 'train' && (
        <>
          <section className="module">
            <div className="module-head">
              <span>{activeWorkout.title}</span>
              <span>CHECKLIST</span>
            </div>
            <div className="module-body">
              <div className="btn-row">
                {state.templates.map((t) => (
                  <button
                    key={t.id}
                    className={`c-btn ${activeWorkout.id === t.id ? 'active' : ''}`}
                    onClick={() =>
                      setState((prev) => ({
                        ...prev,
                        selectedWorkoutId: t.id,
                        checkedExtraMuscles: [],
                      }))
                    }
                  >
                    {t.shortTitle}
                  </button>
                ))}
              </div>

              <div className="dim-text" style={{ marginBottom: 6 }}>
                NUR ABHAKEN (KEIN DOPPELTES TRACKING — WORKOUT LAEUFT IN GOOGLE HEALTH):
              </div>

              {activeWorkout.exercises.map((ex, idx) => {
                const displayName = ex.useAlt && ex.altName ? ex.altName : ex.name;
                const isDone = Boolean(state.checkedExercises[ex.id]);

                return (
                  <div key={ex.id} className="ex-block" style={{ padding: 0 }}>
                    <button
                      onClick={() => toggleExerciseDone(ex.id)}
                      style={{
                        width: '100%',
                        border: 'none',
                        background: isDone ? 'var(--fg)' : 'transparent',
                        color: isDone ? 'var(--bg)' : 'var(--fg)',
                        fontFamily: 'inherit',
                        fontSize: 'inherit',
                        textAlign: 'left',
                        padding: '8px',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700 }}>
                          {isDone ? '[X] ' : '[ ] '}
                          {String(idx + 1).padStart(2, '0')}. {displayName}
                        </div>
                        <div
                          style={{
                            fontSize: '0.8em',
                            opacity: 0.78,
                            marginTop: 2,
                          }}
                        >
                          REF: {ex.sets}X {ex.reps} // {ex.weight}
                          {ex.note ? ` (${ex.note})` : ''}
                        </div>
                      </div>
                      {ex.tag !== 'fest' && (
                        <span
                          style={{
                            fontSize: '0.72em',
                            border: '1px solid currentColor',
                            padding: '1px 4px',
                            textTransform: 'uppercase',
                          }}
                        >
                          {ex.tag}
                        </span>
                      )}
                    </button>

                    {ex.altName && (
                      <div style={{ padding: '4px 8px 6px', borderTop: '1px solid var(--line)' }}>
                        <button
                          className="c-btn outline"
                          style={{ padding: '2px 6px', fontSize: '0.75em' }}
                          onClick={() => toggleVariant(activeWorkout.id, ex.id)}
                        >
                          VARIANTE -&gt; {ex.useAlt ? ex.name : ex.altName}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Extra Muscles Check-off */}
              <div
                style={{
                  borderTop: '1px solid var(--line)',
                  marginTop: 10,
                  paddingTop: 8,
                  marginBottom: 10,
                }}
              >
                <div className="dim-text" style={{ marginBottom: 6 }}>
                  ZUSATZ-MUSKELN HEUTE MITTRAINIERT (OPTIONAL ABHAKEN):
                </div>
                <div className="btn-row">
                  {(activeWorkout.extraMuscleOptions || []).map((m) => {
                    const active = state.checkedExtraMuscles.includes(m);
                    return (
                      <button
                        key={m}
                        className={`c-btn ${active ? 'active' : 'outline'}`}
                        onClick={() => toggleExtraMuscle(m)}
                      >
                        {active ? '[X] ' : '[ ] '}
                        {MUSCLE_META[m].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button className="c-btn solid full" onClick={completeActiveWorkout}>
                SESSION ABSCHLIESSEN [{activeWorkout.shortTitle}]
              </button>
            </div>
          </section>

          <section className="module">
            <div className="module-head">
              <span>7D LOAD MATRIX [TARGET 2.0X]</span>
              <span>ROLLING</span>
            </div>
            <div className="module-body">
              {engine.muscleStats.map((ms) => (
                <div key={ms.muscle} style={{ marginBottom: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84em' }}>
                    <span>{ms.label}</span>
                    <span>
                      {ms.hits7d.toFixed(1)}/2.0X // {ms.hoursSinceLast === null ? 'READY' : `${ms.hoursSinceLast}H`}
                    </span>
                  </div>
                  <SegmentedBar value={ms.hits7d} max={ms.target} />
                </div>
              ))}
            </div>
          </section>

          {state.workoutHistory.length > 0 && (
            <section className="module">
              <div className="module-head">
                <span>SESSION LOG</span>
                <span>{state.workoutHistory.length}</span>
              </div>
              <div className="module-body">
                {state.workoutHistory.slice(0, 6).map((h) => (
                  <div
                    key={h.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '5px 0',
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <div>
                      <div>
                        {h.workoutTitle}
                        {h.extraMuscles && h.extraMuscles.length > 0
                          ? ` + ${h.extraMuscles.map((m) => MUSCLE_META[m].label).join(', ')}`
                          : ''}
                      </div>
                      <div className="dim-text">
                        {new Date(h.completedAt).toLocaleString('de-DE', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                    <button
                      className="c-btn"
                      onClick={() =>
                        setState((prev) => ({
                          ...prev,
                          workoutHistory: prev.workoutHistory.filter((x) => x.id !== h.id),
                        }))
                      }
                    >
                      DEL
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* ================= TAB 3: RATION (AUTO-SYNCED ONLY + TARGETS) ================= */}
      {tab === 'ration' && (
        <>
          <section className="module">
            <div className="module-head">
              <span>RATION SPECS [VEGAN]</span>
              <span>BW {state.bodyWeightKg}KG</span>
            </div>
            <div className="module-body">
              <div className="alert-box">
                <div className="alert-title">30D BASELINE (HIST.)</div>
                <div>
                  {HISTORICAL_30D_AVG.kcal} KC | P:{HISTORICAL_30D_AVG.protein}G | C:
                  {HISTORICAL_30D_AVG.carbs}G | F:{HISTORICAL_30D_AVG.fat}G
                </div>
              </div>

              <div className="btn-row">
                {[
                  { lbl: 'TARGET (2150)', k: 2150, p: 200, c: 200, f: 47 },
                  { lbl: '30D AVG (2178)', k: 2178, p: 180, c: 200, f: 56 },
                  { lbl: 'MAINT (2600)', k: 2600, p: 200, c: 280, f: 65 },
                ].map((pr) => (
                  <button
                    key={pr.lbl}
                    className="c-btn outline"
                    onClick={() =>
                      setState((prev) => ({
                        ...prev,
                        targets: { ...prev.targets, kcal: pr.k, protein: pr.p, carbs: pr.c, fat: pr.f },
                      }))
                    }
                  >
                    {pr.lbl}
                  </button>
                ))}
              </div>

              <div className="grid-2" style={{ marginBottom: 6 }}>
                <label className="dim-text">
                  ZIEL KCAL
                  <input
                    className="c-input"
                    type="number"
                    value={state.targets.kcal}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        targets: { ...prev.targets, kcal: Number(e.target.value) || 0 },
                      }))
                    }
                  />
                </label>
                <label className="dim-text">
                  GEWICHT (KG)
                  <input
                    className="c-input"
                    type="number"
                    value={state.bodyWeightKg}
                    onChange={(e) =>
                      setState((prev) => ({ ...prev, bodyWeightKg: Number(e.target.value) || 88 }))
                    }
                  />
                </label>
                <label className="dim-text">
                  PROTEIN (G)
                  <input
                    className="c-input"
                    type="number"
                    value={state.targets.protein}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        targets: { ...prev.targets, protein: Number(e.target.value) || 0 },
                      }))
                    }
                  />
                </label>
                <label className="dim-text">
                  CARBS (G)
                  <input
                    className="c-input"
                    type="number"
                    value={state.targets.carbs}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        targets: { ...prev.targets, carbs: Number(e.target.value) || 0 },
                      }))
                    }
                  />
                </label>
                <label className="dim-text">
                  FETT (G)
                  <input
                    className="c-input"
                    type="number"
                    value={state.targets.fat}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        targets: { ...prev.targets, fat: Number(e.target.value) || 0 },
                      }))
                    }
                  />
                </label>
              </div>
            </div>
          </section>

          <section className="module">
            <div className="module-head">
              <span>SYNCED RATIONS [{mealsToday.length}]</span>
              <button className="c-btn outline" onClick={triggerHealthShortcut}>
                SYNC
              </button>
            </div>
            <div className="module-body">
              {mealsToday.length === 0 ? (
                <div className="dim-text">
                  KEINE DATEN HEUTE. ERNAEHRUNG WIRD AUTOMATISCH UEBER YAZIO / APPLE HEALTH SYNC EINGELESEN.
                </div>
              ) : (
                mealsToday.map((m) => (
                  <div key={m.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                    <div>
                      {m.time} // {m.label}
                    </div>
                    <div className="dim-text">
                      {m.kcal}KC | P:{m.protein}G | C:{m.carbs}G | F:{m.fat}G
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </>
      )}

      {/* ================= TAB 4: TRACK (3 DISCREET COUNTERS + SLEEP SCORE 3D AVG) ================= */}
      {tab === 'track' && (
        <>
          {/* 1. Google Health Sleep Score 3-Day Average */}
          <section className="module">
            <div className="module-head">
              <span>SLEEP SCORE // GOOGLE HEALTH</span>
              <span>3D AVG</span>
            </div>
            <div className="module-body">
              <div className="lcd-grid-4">
                <div className="lcd-cell">
                  <span className="lcd-lbl">3D AVG</span>
                  <span className="lcd-val">
                    {trackData.sleepScoreAvg3d !== null ? trackData.sleepScoreAvg3d : '---'}
                  </span>
                </div>
                <div className="lcd-cell">
                  <span className="lcd-lbl">LAST</span>
                  <span className="lcd-val">
                    {trackData.latestSleep ? trackData.latestSleep.score : '---'}
                  </span>
                </div>
                <div className="lcd-cell">
                  <span className="lcd-lbl">HOURS</span>
                  <span className="lcd-val">
                    {trackData.latestSleep ? `${trackData.latestSleep.hours}H` : '---'}
                  </span>
                </div>
                <div className="lcd-cell">
                  <span className="lcd-lbl">DAYS</span>
                  <span className="lcd-val">{trackData.sleepScoreCount3d}/3</span>
                </div>
              </div>

              <SegmentedBar value={trackData.sleepScoreAvg3d ?? 0} max={100} />

              <div className="alert-box" style={{ marginTop: 8 }}>
                <div className="alert-title">STIM X SCHLAF EINFLUSS</div>
                <div>{trackData.correlationNote}</div>
              </div>
            </div>
          </section>

          {/* 2. Discreet 3-Counter Streak Bar: PROTO-X (Durchzieh-Modus) & ETHANOL (Alkohol) */}
          <section className="module">
            <div className="module-head">
              <span>DURCHZIEH-MODUS // PROTO-X</span>
              <span>STREAK</span>
            </div>
            <div className="module-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div>
                  <div className="dim-text">CLEAN STREAK</div>
                  <div className="big-readout" style={{ margin: 0 }}>
                    {disciplineStreak.formatted}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button className="c-btn solid" onClick={triggerDisciplineReset}>
                    RESET [0D]
                  </button>
                  {state.disciplineLogs.length > 0 && (
                    <button className="c-btn" onClick={undoDisciplineReset}>
                      UNDO
                    </button>
                  )}
                </div>
              </div>
              <div className="dim-text">
                DAYS CLEAN: {disciplineStreak.days} | TOTAL RESETS: {state.disciplineLogs.length}
              </div>
            </div>
          </section>

          <section className="module">
            <div className="module-head">
              <span>ETHANOL // ALKOHOL STREAK</span>
              <span>HEUTE: {alcoholGlassesToday} GLAS</span>
            </div>
            <div className="module-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div>
                  <div className="dim-text">CLEAN STREAK</div>
                  <div className="big-readout" style={{ margin: 0 }}>
                    {alcoholStreak.formatted}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button className="c-btn solid" onClick={addAlcoholGlass}>
                    +1 GLAS
                  </button>
                  <button
                    className="c-btn outline"
                    disabled={state.alcoholLogs.length === 0}
                    onClick={removeLastAlcoholGlass}
                  >
                    -1
                  </button>
                </div>
              </div>
              <div className="dim-text">
                DAYS CLEAN: {alcoholStreak.days} | TOTAL LOGS: {state.alcoholLogs.length}
              </div>
            </div>
          </section>

          {/* 3. STIM (Koffein) */}
          <section className="module">
            <div className="module-head">
              <span>STIM // KOFFEIN MONITOR</span>
              <span>SINCE: {lastCaffIso ? stimElapsed.formatted : '---'}</span>
            </div>
            <div className="module-body">
              <div className="lcd-grid-4">
                <div className="lcd-cell">
                  <span className="lcd-lbl">HEUTE</span>
                  <span className="lcd-val">{trackData.todayTotalMg}MG</span>
                </div>
                <div className="lcd-cell">
                  <span className="lcd-lbl">AKTIV</span>
                  <span className="lcd-val">~{trackData.activeNowMg}</span>
                </div>
                <div className="lcd-cell">
                  <span className="lcd-lbl">@23:00</span>
                  <span className="lcd-val">~{trackData.estimatedAt2300Mg}</span>
                </div>
                <div className="lcd-cell">
                  <span className="lcd-lbl">LAST</span>
                  <span className="lcd-val">{trackData.lastDoseTime || '--:--'}</span>
                </div>
              </div>

              {trackData.sleepRiskAlert && (
                <div className="alert-box inverted">
                  <div>{trackData.sleepRiskAlert}</div>
                </div>
              )}

              <div className="btn-row">
                {CAFFEINE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    className="c-btn outline"
                    onClick={() => logCaffeine(p.mg, p.label)}
                  >
                    +{p.label} [{p.mg}]
                  </button>
                ))}
              </div>

              <form onSubmit={handleCustomCaffeine} style={{ display: 'flex', gap: 6 }}>
                <input
                  className="c-input"
                  type="number"
                  placeholder="MG"
                  value={caffMg}
                  onChange={(e) => setCaffMg(e.target.value)}
                />
                <input
                  className="c-input"
                  type="time"
                  style={{ width: 105 }}
                  value={caffTime}
                  onChange={(e) => setCaffTime(e.target.value)}
                />
                <button type="submit" className="c-btn solid" style={{ whiteSpace: 'nowrap' }}>
                  +STIM
                </button>
              </form>

              {todayCaffeineEntries.length > 0 && (
                <div style={{ marginTop: 8, borderTop: '1px solid var(--line)', paddingTop: 6 }}>
                  {todayCaffeineEntries.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '4px 0',
                        borderBottom: '1px solid var(--line)',
                      }}
                    >
                      <span>
                        {c.time} // {c.mg}MG [{c.label}]
                      </span>
                      <button
                        className="c-btn"
                        style={{ padding: '1px 5px' }}
                        onClick={() =>
                          setState((prev) => ({
                            ...prev,
                            caffeineLogs: prev.caffeineLogs.filter((x) => x.id !== c.id),
                          }))
                        }
                      >
                        DEL
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="module">
            <div className="module-head">
              <span>7D MATRIX // STIM VS SLEEP SCORE</span>
              <span>LOG</span>
            </div>
            <div className="module-body">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>DATE</th>
                    <th>STIM</th>
                    <th>LAST</th>
                    <th>SCORE</th>
                    <th>HRS</th>
                  </tr>
                </thead>
                <tbody>
                  {trackData.dailyRows.map((r) => (
                    <tr key={r.date}>
                      <td>{r.date.slice(5)}</td>
                      <td>{r.caffeineMg > 0 ? `${r.caffeineMg}MG` : '0'}</td>
                      <td>{r.lastDose || '--:--'}</td>
                      <td>{r.sleepScore !== null ? r.sleepScore : '---'}</td>
                      <td>{r.sleepHours !== null ? `${r.sleepHours}H` : '---'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* ================= TAB 5: SETUP (DISPLAY COLORS ONLY HERE + SYNC) ================= */}
      {tab === 'setup' && (
        <>
          <section className="module">
            <div className="module-head">
              <span>DISPLAY &amp; FARBEN [CASIO]</span>
              <span>{state.theme.preset.toUpperCase()}</span>
            </div>
            <div className="module-body">
              <div className="btn-row">
                <button
                  className={`c-btn ${state.theme.preset === 'night-red' ? 'active' : ''}`}
                  onClick={() => setThemePreset('night-red')}
                >
                  SCHWARZ/ROT
                </button>
                <button
                  className={`c-btn ${state.theme.preset === 'casio-white' ? 'active' : ''}`}
                  onClick={() => setThemePreset('casio-white')}
                >
                  WEISS/SCHWARZ
                </button>
                <button
                  className={`c-btn ${state.theme.preset === 'mil-amber' ? 'active' : ''}`}
                  onClick={() => setThemePreset('mil-amber')}
                >
                  AMBER
                </button>
                <button
                  className={`c-btn ${state.theme.preset === 'lcd-green' ? 'active' : ''}`}
                  onClick={() => setThemePreset('lcd-green')}
                >
                  GREEN
                </button>
              </div>

              <div className="color-row">
                <span>HINTERGRUND (BG)</span>
                <input
                  type="color"
                  className="color-input"
                  value={state.theme.bg}
                  onChange={(e) => updateCustomColor('bg', e.target.value)}
                />
              </div>
              <div className="color-row">
                <span>PANEL-FLAECHE</span>
                <input
                  type="color"
                  className="color-input"
                  value={state.theme.panel}
                  onChange={(e) => updateCustomColor('panel', e.target.value)}
                />
              </div>
              <div className="color-row">
                <span>SCHRIFT / DISPLAY (FG)</span>
                <input
                  type="color"
                  className="color-input"
                  value={state.theme.fg}
                  onChange={(e) => updateCustomColor('fg', e.target.value)}
                />
              </div>
              <div className="color-row">
                <span>SEKUNDAER-TEXT (DIM)</span>
                <input
                  type="color"
                  className="color-input"
                  value={state.theme.dim}
                  onChange={(e) => updateCustomColor('dim', e.target.value)}
                />
              </div>
              <div className="color-row">
                <span>LINIEN / RAHMEN</span>
                <input
                  type="color"
                  className="color-input"
                  value={state.theme.line}
                  onChange={(e) => updateCustomColor('line', e.target.value)}
                />
              </div>
              <div className="color-row" style={{ borderBottom: 'none' }}>
                <span>SCHRIFTGROESSE ({state.theme.fontSizePx}PX)</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  {[11, 12, 13, 14].map((sz) => (
                    <button
                      key={sz}
                      className={`c-btn ${state.theme.fontSizePx === sz ? 'active' : ''}`}
                      onClick={() =>
                        setState((prev) => ({
                          ...prev,
                          theme: { ...prev.theme, fontSizePx: sz },
                        }))
                      }
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="module">
            <div className="module-head">
              <span>TELEMETRY SYNC // YAZIO + GOOGLE HEALTH</span>
              <span>BRIDGE</span>
            </div>
            <div className="module-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                <button className="c-btn solid full" onClick={triggerHealthShortcut}>
                  EXECUTE SHORTCUT SYNC
                </button>
                <button
                  className="c-btn outline full"
                  onClick={() => {
                    applySyncPayload(buildDemoSyncPayload(todayISO));
                    setTab('track');
                  }}
                >
                  LOAD DEMO SYNC [VEGAN + 3D SLEEP SCORE]
                </button>
              </div>

              <div className="dim-text">SYNC-SCHEMA (INCL. SLEEP SCORE):</div>
              <div className="code-block">
                gymcoach://sync?kcal=1150&amp;protein=104&amp;carbs=126&amp;fat=23&amp;lastMeal=13:20&amp;steps=8400&amp;sleepScore=84&amp;sleepHours=7.4
              </div>

              <textarea
                className="c-input"
                rows={2}
                placeholder="SYNC-URL ODER JSON HIER EINFUEGEN..."
                value={syncInput}
                onChange={(e) => setSyncInput(e.target.value)}
              />
              <button
                className="c-btn outline full"
                style={{ marginTop: 6 }}
                onClick={() => {
                  if (applySyncPayload(syncInput)) {
                    setSyncInput('');
                    setTab('ops');
                  }
                }}
              >
                IMPORT PAYLOAD
              </button>
            </div>
          </section>
        </>
      )}

      {/* Casio Bottom Function Keys — Pure Text Only, 0 Symbols */}
      <nav className="watch-nav">
        <div className="watch-nav-inner">
          <button className={`nav-key ${tab === 'ops' ? 'active' : ''}`} onClick={() => setTab('ops')}>
            OPS
          </button>
          <button
            className={`nav-key ${tab === 'train' ? 'active' : ''}`}
            onClick={() => setTab('train')}
          >
            TRAIN
          </button>
          <button
            className={`nav-key ${tab === 'ration' ? 'active' : ''}`}
            onClick={() => setTab('ration')}
          >
            RATION
          </button>
          <button
            className={`nav-key ${tab === 'track' ? 'active' : ''}`}
            onClick={() => setTab('track')}
          >
            TRACK
          </button>
          <button
            className={`nav-key ${tab === 'setup' ? 'active' : ''}`}
            onClick={() => setTab('setup')}
          >
            SETUP
          </button>
        </div>
      </nav>
    </div>
  );
}
