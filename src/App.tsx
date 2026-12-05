import { useEffect, useMemo, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  createInitialState,
  getTodayISO,
  HISTORICAL_30D_AVG,
  parseSetProgression,
  THEME_PRESETS,
} from './data/defaultPlan';
import { recommendWorkouts } from './lib/workoutEngine';
import { buildDailyMealPlan, formatHHMM, parseHHMM } from './lib/mealPlanner';
import { buildDemoSyncPayload, parseHealthSyncPayload } from './lib/healthSync';
import type { AppState, ExerciseItem, MealEntry, ThemeConfig } from './types';

const STORAGE_KEY = 'gymcoach_casio_v2';

type TabKey = 'today' | 'training' | 'nutrition' | 'config';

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

export default function App() {
  const [state, setState] = useState<AppState>(loadState);
  const [tab, setTab] = useState<TabKey>('today');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  // Quick meal form
  const [showMealForm, setShowMealForm] = useState(false);
  const [mealLabel, setMealLabel] = useState('');
  const [mealTime, setMealTime] = useState(() =>
    formatHHMM(new Date().getHours() * 60 + new Date().getMinutes())
  );
  const [mealKcal, setMealKcal] = useState('');
  const [mealProtein, setMealProtein] = useState('');
  const [mealCarbs, setMealCarbs] = useState('');
  const [mealFat, setMealFat] = useState('');

  // Quick add exercise
  const [newExName, setNewExName] = useState('');
  const [newExWeight, setNewExWeight] = useState('');
  const [newExReps, setNewExReps] = useState('12-10-8');
  const [newExSets, setNewExSets] = useState('3');

  const [syncInput, setSyncInput] = useState('');

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    window.clearTimeout((window as unknown as { __gcToast?: number }).__gcToast);
    (window as unknown as { __gcToast?: number }).__gcToast = window.setTimeout(
      () => setStatusMsg(null),
      3200
    );
  };

  // Apply live CSS variables for Casio theme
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
      // ignore quota error
    }
  }, [state]);

  // 1-second Casio digital clock tick
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const applySyncPayload = (raw: string) => {
    const parsed = parseHealthSyncPayload(raw, getTodayISO());
    if (!parsed) {
      flashStatus('ERR: SYNC-DATEN UNGUELTIG');
      return false;
    }
    setState((prev) => {
      const today = getTodayISO();
      const keptManual = prev.meals.filter(
        (m) => m.date !== today || m.source !== 'apple_health'
      );
      return {
        ...prev,
        meals: [...keptManual, ...parsed.meals],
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

  const triggerAppleHealthShortcut = () => {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIOS) {
      window.location.href = 'shortcuts://run-shortcut?name=GymCoach%20Sync';
    } else {
      setTab('config');
      flashStatus('IOS-MODUS: STARTET KURZBEFEHL "GYMCOACH SYNC"');
    }
  };

  const handleAddMeal = (e: React.FormEvent) => {
    e.preventDefault();
    const kcal = Number(mealKcal) || 0;
    const protein = Number(mealProtein) || 0;
    const carbs = Number(mealCarbs) || 0;
    const fat = Number(mealFat) || 0;
    if (kcal <= 0 && protein <= 0) {
      flashStatus('ERR: KCAL ODER PROTEIN EINGEBEN');
      return;
    }
    const entry: MealEntry = {
      id: `m-${Date.now()}`,
      date: todayISO,
      time: mealTime || formatHHMM(nowMinutes),
      label: (mealLabel.trim() || 'MAHLZEIT').toUpperCase(),
      kcal,
      protein,
      carbs,
      fat,
      source: 'manual',
    };
    setState((prev) => ({ ...prev, meals: [...prev.meals, entry] }));
    setMealLabel('');
    setMealKcal('');
    setMealProtein('');
    setMealCarbs('');
    setMealFat('');
    setShowMealForm(false);
    flashStatus(`LOGGED ${entry.time} // ${entry.kcal} KCAL`);
  };

  const toggleSetCheck = (exId: string, setIdx: number, totalSets: number) => {
    setState((prev) => {
      const current = prev.activeSessionChecks[exId]
        ? [...prev.activeSessionChecks[exId]]
        : Array.from({ length: totalSets }, () => false);
      while (current.length < totalSets) current.push(false);
      current[setIdx] = !current[setIdx];
      return {
        ...prev,
        activeSessionChecks: { ...prev.activeSessionChecks, [exId]: current },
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
    setState((prev) => ({
      ...prev,
      workoutHistory: [
        {
          id: `w-${Date.now()}`,
          workoutId: activeWorkout.id,
          workoutTitle: activeWorkout.shortTitle,
          completedAt: new Date().toISOString(),
        },
        ...prev.workoutHistory,
      ],
      selectedWorkoutId: null,
      activeSessionChecks: {},
    }));
    flashStatus(`WORKOUT LOGGED: ${activeWorkout.shortTitle}`);
    setTab('today');
  };

  const addExerciseToActive = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExName.trim()) return;
    const setsNum = Math.max(1, Number(newExSets) || 3);
    const wStr = newExWeight.trim() || 'BW';
    const rStr = newExReps.trim() || '10';
    const item: ExerciseItem = {
      id: `${activeWorkout.id}-${Date.now()}`,
      name: newExName.trim().toUpperCase(),
      sets: setsNum,
      reps: rStr,
      weight: wStr,
      setPlan: parseSetProgression(setsNum, wStr, rStr),
      tag: 'fest',
    };
    setState((prev) => ({
      ...prev,
      templates: prev.templates.map((t) =>
        t.id === activeWorkout.id ? { ...t, exercises: [...t.exercises, item] } : t
      ),
    }));
    setNewExName('');
    setNewExWeight('');
    flashStatus(`ADDED: ${item.name}`);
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

  const quickGymTimes = [
    { label: '+45M', value: formatHHMM(nowMinutes + 45) },
    { label: '14:00', value: '14:00' },
    { label: '16:00', value: '16:00' },
    { label: '17:30', value: '17:30' },
    { label: '19:00', value: '19:00' },
    { label: '20:30', value: '20:30' },
  ];

  return (
    <div className="casio-shell">
      {/* Watch Bezel Header */}
      <header className="watch-top">
        <div className="watch-top-row">
          <div>
            <div className="watch-brand">GC-88 // TACTICAL TRAINER</div>
            <div className="watch-clock">{timeStr}</div>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              className="c-btn outline"
              onClick={() =>
                setThemePreset(state.theme.preset === 'casio-white' ? 'night-red' : 'casio-white')
              }
            >
              {state.theme.preset === 'casio-white' ? 'RED' : 'WHT'}
            </button>
            <button className="c-btn solid" onClick={triggerAppleHealthShortcut}>
              SYNC
            </button>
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
          <span className="lcd-lbl">ACT-KC</span>
          <span className="lcd-val">{state.health.activeKcal > 0 ? state.health.activeKcal : '---'}</span>
        </div>
        <div className="lcd-cell">
          <span className="lcd-lbl">SLEEP</span>
          <span className="lcd-val">
            {state.health.sleepHours > 0 ? `${state.health.sleepHours}H` : '---'}
          </span>
        </div>
        <div className="lcd-cell">
          <span className="lcd-lbl">OFFEN</span>
          <span className="lcd-val">{mealPlan.remaining.kcal}</span>
        </div>
      </div>

      {/* ================= TAB 1: HEUTE ================= */}
      {tab === 'today' && (
        <>
          <section className="module">
            <div className="module-head">
              <span>{engine.alreadyTrainedToday ? 'STATUS: DONE' : 'NEXT WORKOUT [2X/WK]'}</span>
              <span>
                [{engine.alreadyTrainedToday ? 'OK' : (activeRec?.status || 'GUT').toUpperCase()}]
              </span>
            </div>
            <div className="module-body">
              <div className="big-readout">{activeWorkout.title}</div>

              {engine.alreadyTrainedToday && (
                <div className="alert-box">
                  <div className="alert-title">HEUTE BEREITS ABGESCHLOSSEN</div>
                  <div>{engine.alreadyTrainedToday.workoutTitle} GELOGGT // FOKUS: PROTEIN &amp; REGENERATION</div>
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
                <button className="c-btn solid full" onClick={() => setTab('training')}>
                  START {activeWorkout.shortTitle} [{activeWorkout.exercises.length} UEBUNGEN] &gt;
                </button>
              )}
            </div>
          </section>

          {/* Gym Time & Meal Planner */}
          <section className="module">
            <div className="module-head">
              <span>FUEL TIMING // GYM-PLANER</span>
              <button className="c-btn outline" onClick={() => setShowMealForm((v) => !v)}>
                {showMealForm ? 'CLOSE' : '+MEAL'}
              </button>
            </div>
            <div className="module-body">
              <div className="dim-text" style={{ marginBottom: 4 }}>
                GYM-UHRZEIT WAEHLEN:
              </div>
              <div className="btn-row">
                {quickGymTimes.map((qt) => (
                  <button
                    key={qt.label}
                    className={`c-btn ${!state.isRestDay && state.gymTime === qt.value ? 'active' : ''}`}
                    onClick={() =>
                      setState((prev) => ({ ...prev, isRestDay: false, gymTime: qt.value }))
                    }
                  >
                    {qt.label}
                  </button>
                ))}
                <button
                  className={`c-btn ${state.isRestDay ? 'active' : ''}`}
                  onClick={() => setState((prev) => ({ ...prev, isRestDay: true }))}
                >
                  OFF
                </button>
              </div>

              {!state.isRestDay && (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    border: '1px solid var(--line)',
                    padding: '4px 7px',
                    marginBottom: 8,
                  }}
                >
                  <span>GYM START:</span>
                  <input
                    type="time"
                    className="c-input"
                    style={{ width: 96, padding: '2px 4px' }}
                    value={state.gymTime}
                    onChange={(e) =>
                      setState((prev) => ({ ...prev, isRestDay: false, gymTime: e.target.value }))
                    }
                  />
                </div>
              )}

              {/* Macro Readout Grid */}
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
                  <div className="alert-title">[{mealPlan.urgentBanner.level.toUpperCase()}] {mealPlan.urgentBanner.title}</div>
                  <div>{mealPlan.urgentBanner.message}</div>
                </div>
              )}

              {showMealForm && (
                <form
                  onSubmit={handleAddMeal}
                  style={{
                    border: '1px solid var(--fg)',
                    padding: 8,
                    marginBottom: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div className="grid-2">
                    <input
                      className="c-input"
                      placeholder="NAME (Z.B. SKYR)"
                      value={mealLabel}
                      onChange={(e) => setMealLabel(e.target.value)}
                    />
                    <input
                      type="time"
                      className="c-input"
                      value={mealTime}
                      onChange={(e) => setMealTime(e.target.value)}
                    />
                  </div>
                  <div className="grid-2">
                    <input
                      className="c-input"
                      type="number"
                      placeholder="KCAL"
                      value={mealKcal}
                      onChange={(e) => setMealKcal(e.target.value)}
                    />
                    <input
                      className="c-input"
                      type="number"
                      placeholder="PROTEIN (G)"
                      value={mealProtein}
                      onChange={(e) => setMealProtein(e.target.value)}
                    />
                  </div>
                  <div className="grid-2">
                    <input
                      className="c-input"
                      type="number"
                      placeholder="CARBS (G)"
                      value={mealCarbs}
                      onChange={(e) => setMealCarbs(e.target.value)}
                    />
                    <input
                      className="c-input"
                      type="number"
                      placeholder="FETT (G)"
                      value={mealFat}
                      onChange={(e) => setMealFat(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="c-btn solid full">
                    SAVE MEAL
                  </button>
                </form>
              )}

              {/* Chronological Casio Schedule */}
              <div>
                {mealPlan.timeline.map((slot) => (
                  <div key={slot.id} className={`tl-row ${slot.type}`}>
                    <div className="tl-time">
                      {slot.time}
                      {slot.endTime ? <div className="dim-text">{slot.endTime}</div> : null}
                    </div>
                    <div>
                      <div className="tl-title">
                        {slot.type === 'eaten' ? '[OK] ' : slot.type === 'gym' ? '[GYM] ' : '[PLAN] '}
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

      {/* ================= TAB 2: TRAINING ================= */}
      {tab === 'training' && (
        <>
          <section className="module">
            <div className="module-head">
              <span>7D MUSCLE MATRIX [TARGET 2.0X]</span>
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

          <section className="module">
            <div className="module-head">
              <span>{activeWorkout.title}</span>
              <span>SET-BY-SET</span>
            </div>
            <div className="module-body">
              <div className="btn-row">
                {state.templates.map((t) => (
                  <button
                    key={t.id}
                    className={`c-btn ${activeWorkout.id === t.id ? 'active' : ''}`}
                    onClick={() => setState((prev) => ({ ...prev, selectedWorkoutId: t.id }))}
                  >
                    {t.shortTitle}
                  </button>
                ))}
              </div>

              {activeWorkout.exercises.map((ex, idx) => {
                const displayName = ex.useAlt && ex.altName ? ex.altName : ex.name;
                const checks = state.activeSessionChecks[ex.id] || [];
                const setSpecs =
                  ex.setPlan && ex.setPlan.length > 0
                    ? ex.setPlan
                    : parseSetProgression(ex.sets, ex.weight, ex.reps);

                return (
                  <div key={ex.id} className="ex-block">
                    <div className="ex-head">
                      <span className="ex-name">
                        {String(idx + 1).padStart(2, '0')}. {displayName}
                      </span>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        {ex.tag !== 'fest' && <span className="ex-tag">{ex.tag}</span>}
                        <button
                          className="c-btn"
                          style={{ padding: '1px 5px' }}
                          onClick={() =>
                            setState((prev) => ({
                              ...prev,
                              templates: prev.templates.map((t) =>
                                t.id === activeWorkout.id
                                  ? { ...t, exercises: t.exercises.filter((e) => e.id !== ex.id) }
                                  : t
                              ),
                            }))
                          }
                        >
                          X
                        </button>
                      </div>
                    </div>

                    {ex.note && <div className="dim-text">&gt; {ex.note}</div>}

                    {ex.altName && (
                      <div style={{ marginTop: 4 }}>
                        <button
                          className="c-btn outline"
                          style={{ padding: '2px 6px', fontSize: '0.75em' }}
                          onClick={() => toggleVariant(activeWorkout.id, ex.id)}
                        >
                          SWAP -&gt; {ex.useAlt ? ex.name : ex.altName}
                        </button>
                      </div>
                    )}

                    <div className="set-grid">
                      {setSpecs.map((spec, sIdx) => {
                        const done = Boolean(checks[sIdx]);
                        return (
                          <button
                            key={sIdx}
                            className={`set-cell ${done ? 'done' : ''}`}
                            onClick={() => toggleSetCheck(ex.id, sIdx, setSpecs.length)}
                          >
                            {done ? '[X] ' : '[ ] '}S{spec.setNumber}: {spec.weight}x{spec.reps}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              <button className="c-btn solid full" onClick={completeActiveWorkout}>
                COMPLETE &amp; LOG {activeWorkout.shortTitle}
              </button>

              <form
                onSubmit={addExerciseToActive}
                style={{
                  marginTop: 10,
                  paddingTop: 8,
                  borderTop: '1px solid var(--line)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div className="dim-text">+ UEBUNG HINZUFUEGEN</div>
                <input
                  className="c-input"
                  placeholder="UEBUNGSNAME"
                  value={newExName}
                  onChange={(e) => setNewExName(e.target.value)}
                />
                <div className="grid-2">
                  <input
                    className="c-input"
                    placeholder="KG (Z.B. 45-55-55)"
                    value={newExWeight}
                    onChange={(e) => setNewExWeight(e.target.value)}
                  />
                  <input
                    className="c-input"
                    placeholder="WDH (Z.B. 10-9-8)"
                    value={newExReps}
                    onChange={(e) => setNewExReps(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="c-input"
                    type="number"
                    style={{ width: 64 }}
                    value={newExSets}
                    onChange={(e) => setNewExSets(e.target.value)}
                  />
                  <button type="submit" className="c-btn outline full">
                    ADD EXERCISE
                  </button>
                </div>
              </form>
            </div>
          </section>

          {state.workoutHistory.length > 0 && (
            <section className="module">
              <div className="module-head">
                <span>LOG HISTORY</span>
                <span>{state.workoutHistory.length}</span>
              </div>
              <div className="module-body">
                {state.workoutHistory.slice(0, 8).map((h) => (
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
                      <div>{h.workoutTitle}</div>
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

      {/* ================= TAB 3: ERNAEHRUNG ================= */}
      {tab === 'nutrition' && (
        <>
          <section className="module">
            <div className="module-head">
              <span>PROFIL &amp; TAGESZIELE</span>
              <span>BW {state.bodyWeightKg}KG</span>
            </div>
            <div className="module-body">
              <div className="alert-box">
                <div className="alert-title">30-TAGE-DURCHSCHNITT (REFERENZ)</div>
                <div>
                  {HISTORICAL_30D_AVG.kcal} KCAL | P: {HISTORICAL_30D_AVG.protein}G | C:{' '}
                  {HISTORICAL_30D_AVG.carbs}G | F: {HISTORICAL_30D_AVG.fat}G
                </div>
              </div>

              <div className="btn-row">
                {[
                  { lbl: 'RUBEN CUT (2150)', k: 2150, p: 200, c: 200, f: 47 },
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
                  KOERPERGEWICHT (KG)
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

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={state.targets.addActiveKcalBonus}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      targets: { ...prev.targets, addActiveKcalBonus: e.target.checked },
                    }))
                  }
                />
                <span>50% AKTIV-KCAL UEBER 300 ANRECHNEN</span>
              </label>
            </div>
          </section>

          <section className="module">
            <div className="module-head">
              <span>MEALS HEUTE [{mealsToday.length}]</span>
              <button
                className="c-btn outline"
                onClick={() => {
                  setTab('today');
                  setShowMealForm(true);
                }}
              >
                +NEW
              </button>
            </div>
            <div className="module-body">
              {mealsToday.length === 0 ? (
                <div className="dim-text">KEINE EINTRAGUNGEN HEUTE.</div>
              ) : (
                mealsToday.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '6px 0',
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <div>
                      <div>
                        {m.time} // {m.label}
                      </div>
                      <div className="dim-text">
                        {m.kcal}KC | P:{m.protein}G | C:{m.carbs}G | F:{m.fat}G
                      </div>
                    </div>
                    <button
                      className="c-btn"
                      onClick={() =>
                        setState((prev) => ({
                          ...prev,
                          meals: prev.meals.filter((x) => x.id !== m.id),
                        }))
                      }
                    >
                      DEL
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </>
      )}

      {/* ================= TAB 4: CONFIG / DISPLAY / SYNC ================= */}
      {tab === 'config' && (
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
              <span>APPLE HEALTH / YAZIO SYNC</span>
              <span>SHORTCUT</span>
            </div>
            <div className="module-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                <button className="c-btn solid full" onClick={triggerAppleHealthShortcut}>
                  RUN SHORTCUT: GYMCOACH SYNC
                </button>
                <button
                  className="c-btn outline full"
                  onClick={() => {
                    applySyncPayload(buildDemoSyncPayload(todayISO));
                    setTab('today');
                  }}
                >
                  LOAD DEMO SYNC (TEST)
                </button>
              </div>

              <div className="dim-text">URL-SCHEMA FUER IOS KURZBEFEHL:</div>
              <div className="code-block">
                gymcoach://sync?kcal=1350&amp;protein=115&amp;carbs=120&amp;fat=28&amp;lastMeal=13:20&amp;steps=8400&amp;activeKcal=450&amp;sleepHours=7.5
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
                    setTab('today');
                  }
                }}
              >
                IMPORT PAYLOAD
              </button>
            </div>
          </section>
        </>
      )}

      {/* Casio Bottom Function Keys */}
      <nav className="watch-nav">
        <div className="watch-nav-inner">
          <button className={`nav-key ${tab === 'today' ? 'active' : ''}`} onClick={() => setTab('today')}>
            HEUTE
          </button>
          <button
            className={`nav-key ${tab === 'training' ? 'active' : ''}`}
            onClick={() => setTab('training')}
          >
            TRAIN
          </button>
          <button
            className={`nav-key ${tab === 'nutrition' ? 'active' : ''}`}
            onClick={() => setTab('nutrition')}
          >
            FUEL
          </button>
          <button
            className={`nav-key ${tab === 'config' ? 'active' : ''}`}
            onClick={() => setTab('config')}
          >
            SETUP
          </button>
        </div>
      </nav>
    </div>
  );
}
