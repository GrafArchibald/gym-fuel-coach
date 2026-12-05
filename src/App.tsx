import { useEffect, useMemo, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  Activity,
  CheckCircle2,
  Clock,
  Dumbbell,
  Flame,
  Plus,
  RefreshCw,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  Utensils,
} from 'lucide-react';
import { createInitialState, getTodayISO } from './data/defaultPlan';
import { recommendWorkouts } from './lib/workoutEngine';
import { buildDailyMealPlan, formatHHMM, parseHHMM } from './lib/mealPlanner';
import { buildDemoSyncPayload, parseHealthSyncPayload } from './lib/healthSync';
import type { AppState, ExerciseItem, MealEntry } from './types';

const STORAGE_KEY = 'gymcoach_state_v1';

type TabKey = 'today' | 'training' | 'nutrition' | 'sync';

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
    };
  } catch {
    return initial;
  }
}

export default function App() {
  const [state, setState] = useState<AppState>(loadState);
  const [tab, setTab] = useState<TabKey>('today');
  const [toast, setToast] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  // Quick meal form state
  const [showMealForm, setShowMealForm] = useState(false);
  const [mealLabel, setMealLabel] = useState('');
  const [mealTime, setMealTime] = useState(() => formatHHMM(new Date().getHours() * 60 + new Date().getMinutes()));
  const [mealKcal, setMealKcal] = useState('');
  const [mealProtein, setMealProtein] = useState('');
  const [mealCarbs, setMealCarbs] = useState('');
  const [mealFat, setMealFat] = useState('');

  // Quick add exercise form
  const [newExName, setNewExName] = useState('');
  const [newExWeight, setNewExWeight] = useState('');
  const [newExReps, setNewExReps] = useState('10-12');
  const [newExSets, setNewExSets] = useState('3');

  // Manual sync paste box
  const [syncInput, setSyncInput] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    window.clearTimeout((window as unknown as { __gcToast?: number }).__gcToast);
    (window as unknown as { __gcToast?: number }).__gcToast = window.setTimeout(
      () => setToast(null),
      3200
    );
  };

  // Persist state
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota issues
    }
  }, [state]);

  // Refresh clock every minute
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const applySyncPayload = (raw: string) => {
    const parsed = parseHealthSyncPayload(raw, getTodayISO());
    if (!parsed) {
      showToast('Sync-Daten konnten nicht gelesen werden.');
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
    showToast(`Sync erfolgreich: ${parsed.summaryText}`);
    return true;
  };

  // Deep-link listener for iOS (gymcoach://sync?data=...) & Web (?sync=...)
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
      .catch(() => {
        // Web browser without native bridge
      });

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
      setTab('sync');
      showToast('Auf dem iPhone startet dieser Button direkt deinen Apple-Health-Kurzbefehl.');
    }
  };

  const handleAddMeal = (e: React.FormEvent) => {
    e.preventDefault();
    const kcal = Number(mealKcal) || 0;
    const protein = Number(mealProtein) || 0;
    const carbs = Number(mealCarbs) || 0;
    const fat = Number(mealFat) || 0;
    if (kcal <= 0 && protein <= 0) {
      showToast('Bitte mindestens Kalorien oder Protein eingeben.');
      return;
    }
    const entry: MealEntry = {
      id: `m-${Date.now()}`,
      date: todayISO,
      time: mealTime || formatHHMM(nowMinutes),
      label: mealLabel.trim() || 'Mahlzeit',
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
    showToast(`Mahlzeit um ${entry.time} Uhr eingetragen.`);
  };

  const deleteMeal = (id: string) => {
    setState((prev) => ({ ...prev, meals: prev.meals.filter((m) => m.id !== id) }));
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
        activeSessionChecks: {
          ...prev.activeSessionChecks,
          [exId]: current,
        },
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
          workoutTitle: activeWorkout.title,
          completedAt: new Date().toISOString(),
        },
        ...prev.workoutHistory,
      ],
      selectedWorkoutId: null,
      activeSessionChecks: {},
    }));
    showToast(`${activeWorkout.shortTitle} als erledigt gespeichert! Wochenbilanz aktualisiert.`);
    setTab('today');
  };

  const deleteHistoryEntry = (id: string) => {
    setState((prev) => ({
      ...prev,
      workoutHistory: prev.workoutHistory.filter((h) => h.id !== id),
    }));
  };

  const addExerciseToActive = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExName.trim()) return;
    const item: ExerciseItem = {
      id: `${activeWorkout.id}-${Date.now()}`,
      name: newExName.trim(),
      sets: Math.max(1, Number(newExSets) || 3),
      reps: newExReps.trim() || '10-12',
      weight: newExWeight.trim() || 'Eigengewicht',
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
    showToast('Übung hinzugefügt.');
  };

  const removeExercise = (workoutId: string, exId: string) => {
    setState((prev) => ({
      ...prev,
      templates: prev.templates.map((t) =>
        t.id === workoutId
          ? { ...t, exercises: t.exercises.filter((e) => e.id !== exId) }
          : t
      ),
    }));
  };

  const formattedDate = now.toLocaleDateString('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const quickGymTimes = [
    { label: 'In 45m', value: formatHHMM(nowMinutes + 45) },
    { label: '14:00', value: '14:00' },
    { label: '16:00', value: '16:00' },
    { label: '17:30', value: '17:30' },
    { label: '19:00', value: '19:00' },
    { label: '20:30', value: '20:30' },
  ];

  return (
    <div className="app-shell">
      {toast && <div className="toast">{toast}</div>}

      <header className="top-header">
        <div>
          <h1 className="app-title">GymCoach</h1>
          <div className="date-sub">{formattedDate}</div>
        </div>
        <button className="sync-pill" onClick={triggerAppleHealthShortcut}>
          <RefreshCw size={14} />
          Health Sync
        </button>
      </header>

      {/* Activity Strip */}
      <div className="health-strip">
        <div className="stat-chip">
          <span className="label">Schritte</span>
          <span className="val">
            {state.health.steps > 0 ? state.health.steps.toLocaleString('de-DE') : '—'}
          </span>
        </div>
        <div className="stat-chip">
          <span className="label">Aktiv-kcal</span>
          <span className="val">
            {state.health.activeKcal > 0 ? `${state.health.activeKcal} kcal` : '—'}
          </span>
        </div>
        <div className="stat-chip">
          <span className="label">Schlaf</span>
          <span className="val">
            {state.health.sleepHours > 0 ? `${state.health.sleepHours} Std.` : '—'}
          </span>
        </div>
      </div>

      {/* ================= TAB 1: HEUTE ================= */}
      {tab === 'today' && (
        <>
          <section className="card hero-card">
            <div className="card-head">
              <div>
                <div className="eyebrow">
                  {engine.alreadyTrainedToday ? 'Heute bereits erledigt' : 'Empfehlung für heute'}
                </div>
                <h2 className="card-title">{activeWorkout.title}</h2>
              </div>
              <span
                className={`badge ${
                  activeRec?.status === 'erholung'
                    ? 'amber'
                    : activeRec?.status === 'optimal'
                      ? ''
                      : 'blue'
                }`}
              >
                <Sparkles size={12} />
                {engine.alreadyTrainedToday
                  ? 'Erledigt'
                  : activeRec?.status === 'optimal'
                    ? 'Top-Match'
                    : activeRec?.status === 'erholung'
                      ? 'Regeneration'
                      : 'Gut'}
              </span>
            </div>

            {engine.alreadyTrainedToday && (
              <div className="banner good">
                <div className="banner-title">Stark! Heute schon trainiert 🎉</div>
                {engine.alreadyTrainedToday.workoutTitle} wurde geloggt. Fokus jetzt auf Protein &amp; Erholung.
              </div>
            )}

            <div className="reasons">
              {(activeRec?.reasons || []).map((r, i) => (
                <div key={i} className="reason-row">
                  <CheckCircle2 size={14} color="#38bdf8" />
                  <span>{r}</span>
                </div>
              ))}
            </div>

            <div className="chip-row">
              {engine.recommendations.map((rec) => (
                <button
                  key={rec.workout.id}
                  className={`pill-btn ${!state.isRestDay && activeWorkout.id === rec.workout.id ? 'active' : ''}`}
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
                className={`pill-btn ${state.isRestDay ? 'active' : ''}`}
                onClick={() => setState((prev) => ({ ...prev, isRestDay: true }))}
              >
                Ruhetag
              </button>
            </div>

            {!state.isRestDay && (
              <button className="btn primary" onClick={() => setTab('training')}>
                <Dumbbell size={17} />
                {activeWorkout.shortTitle} öffnen ({activeWorkout.exercises.length} Übungen)
              </button>
            )}
          </section>

          {/* Gym Time & Meal Planner */}
          <section className="card">
            <div className="card-head">
              <div>
                <div className="eyebrow">Yazio &amp; Essens-Timing</div>
                <h2 className="card-title">Wann gehst du heute ins Gym?</h2>
              </div>
              <button className="btn small" onClick={() => setShowMealForm((v) => !v)}>
                <Plus size={14} /> Mahlzeit
              </button>
            </div>

            <div className="chip-row">
              {quickGymTimes.map((qt) => (
                <button
                  key={qt.label}
                  className={`pill-btn ${!state.isRestDay && state.gymTime === qt.value ? 'active' : ''}`}
                  onClick={() =>
                    setState((prev) => ({ ...prev, isRestDay: false, gymTime: qt.value }))
                  }
                >
                  {qt.label}
                </button>
              ))}
              <button
                className={`pill-btn ${state.isRestDay ? 'active' : ''}`}
                onClick={() => setState((prev) => ({ ...prev, isRestDay: true }))}
              >
                Kein Gym
              </button>
            </div>

            {!state.isRestDay && (
              <div className="time-picker-row">
                <span style={{ fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Clock size={15} color="#38bdf8" /> Genaue Gym-Startzeit:
                </span>
                <input
                  type="time"
                  className="time-input"
                  value={state.gymTime}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, isRestDay: false, gymTime: e.target.value }))
                  }
                />
              </div>
            )}

            {/* Macro Progress */}
            <div className="macro-grid">
              {[
                { label: 'Kcal', eaten: mealPlan.eaten.kcal, target: mealPlan.effectiveTargets.kcal, unit: '' },
                { label: 'Protein', eaten: mealPlan.eaten.protein, target: mealPlan.effectiveTargets.protein, unit: 'g' },
                { label: 'Carbs', eaten: mealPlan.eaten.carbs, target: mealPlan.effectiveTargets.carbs, unit: 'g' },
                { label: 'Fett', eaten: mealPlan.eaten.fat, target: mealPlan.effectiveTargets.fat, unit: 'g' },
              ].map((m) => {
                const pct = Math.min(100, Math.round((m.eaten / Math.max(1, m.target)) * 100));
                return (
                  <div key={m.label} className="macro-box">
                    <div className="m-label">{m.label}</div>
                    <div className="m-val">
                      {m.eaten}
                      {m.unit}
                    </div>
                    <div className="m-sub">
                      / {m.target}
                      {m.unit}
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            {mealPlan.urgentBanner && (
              <div className={`banner ${mealPlan.urgentBanner.level}`}>
                <div className="banner-title">{mealPlan.urgentBanner.title}</div>
                <div>{mealPlan.urgentBanner.message}</div>
              </div>
            )}

            {showMealForm && (
              <form
                onSubmit={handleAddMeal}
                style={{
                  background: '#0d1424',
                  border: '1px solid var(--border)',
                  borderRadius: 14,
                  padding: 12,
                  marginBottom: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div className="form-grid-2">
                  <input
                    className="input-field"
                    placeholder="Mahlzeit (z.B. Skyr + Banane)"
                    value={mealLabel}
                    onChange={(e) => setMealLabel(e.target.value)}
                  />
                  <input
                    type="time"
                    className="input-field"
                    value={mealTime}
                    onChange={(e) => setMealTime(e.target.value)}
                  />
                </div>
                <div className="form-grid-2">
                  <input
                    className="input-field"
                    type="number"
                    placeholder="Kcal (z.B. 650)"
                    value={mealKcal}
                    onChange={(e) => setMealKcal(e.target.value)}
                  />
                  <input
                    className="input-field"
                    type="number"
                    placeholder="Protein g (z.B. 45)"
                    value={mealProtein}
                    onChange={(e) => setMealProtein(e.target.value)}
                  />
                </div>
                <div className="form-grid-2">
                  <input
                    className="input-field"
                    type="number"
                    placeholder="Carbs g (z.B. 80)"
                    value={mealCarbs}
                    onChange={(e) => setMealCarbs(e.target.value)}
                  />
                  <input
                    className="input-field"
                    type="number"
                    placeholder="Fett g (z.B. 15)"
                    value={mealFat}
                    onChange={(e) => setMealFat(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn primary">
                  Mahlzeit speichern
                </button>
              </form>
            )}

            {/* Timeline */}
            <div className="timeline">
              {mealPlan.timeline.map((slot) => (
                <div key={slot.id} className={`slot-item ${slot.type}`}>
                  <div className="slot-time">
                    {slot.time}
                    {slot.endTime ? (
                      <div style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>{slot.endTime}</div>
                    ) : null}
                  </div>
                  <div className="slot-body">
                    <div className="slot-title">
                      {slot.type === 'eaten' ? '✓ ' : slot.type === 'gym' ? '🏋️ ' : ''}
                      {slot.title}
                    </div>
                    {slot.type !== 'gym' && (
                      <div className="slot-macros">
                        {slot.kcal} kcal · P {slot.protein}g · C {slot.carbs}g · F {slot.fat}g
                      </div>
                    )}
                    <div className="slot-hint">{slot.suggestion}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* ================= TAB 2: TRAINING ================= */}
      {tab === 'training' && (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <div className="eyebrow">Rollierende 7-Tage-Bilanz</div>
                <h2 className="card-title">Ziel: Jede Muskelgruppe 2× / Woche</h2>
              </div>
            </div>
            {engine.muscleStats.map((ms) => {
              const pct = Math.min(100, Math.round((ms.hits7d / ms.target) * 100));
              const barColor =
                ms.hits7d >= 2 ? '#22c55e' : ms.hits7d >= 1 ? '#f59e0b' : '#ef4444';
              return (
                <div key={ms.muscle} className="muscle-row">
                  <div className="muscle-row-top">
                    <span style={{ fontWeight: 700 }}>{ms.label}</span>
                    <span style={{ color: 'var(--muted)' }}>
                      <b style={{ color: '#fff' }}>{ms.hits7d.toFixed(1)}</b> / 2.0× ·{' '}
                      {ms.hoursSinceLast === null ? 'Frisch' : `vor ${ms.hoursSinceLast}h`}
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${Math.max(4, pct)}%`, background: barColor }}
                    />
                  </div>
                </div>
              );
            })}
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <div className="eyebrow">Dein Plan (Reihenfolge &amp; Gewichte)</div>
                <h2 className="card-title">{activeWorkout.title}</h2>
              </div>
            </div>

            <div className="chip-row">
              {state.templates.map((t) => (
                <button
                  key={t.id}
                  className={`pill-btn ${activeWorkout.id === t.id ? 'active' : ''}`}
                  onClick={() => setState((prev) => ({ ...prev, selectedWorkoutId: t.id }))}
                >
                  {t.shortTitle}
                </button>
              ))}
            </div>

            {activeWorkout.exercises.map((ex, idx) => {
              const displayName = ex.useAlt && ex.altName ? ex.altName : ex.name;
              const checks = state.activeSessionChecks[ex.id] || [];
              return (
                <div key={ex.id} className="exercise-card">
                  <div className="ex-top">
                    <div>
                      <div className="ex-name">
                        #{idx + 1} {displayName}
                      </div>
                      <div className="ex-meta">
                        {ex.sets} Sets × {ex.reps} · {ex.weight}
                      </div>
                      {ex.note && <div className="ex-note">{ex.note}</div>}
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {ex.tag !== 'fest' && (
                        <span
                          className={`badge ${
                            ex.tag === 'optional'
                              ? 'purple'
                              : ex.tag === 'supersatz'
                                ? 'amber'
                                : 'blue'
                          }`}
                        >
                          {ex.tag}
                        </span>
                      )}
                      <button
                        className="btn small danger"
                        style={{ padding: '4px 7px' }}
                        onClick={() => removeExercise(activeWorkout.id, ex.id)}
                        title="Übung entfernen"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {ex.altName && (
                    <div style={{ marginTop: 7 }}>
                      <button
                        className="pill-btn"
                        onClick={() => toggleVariant(activeWorkout.id, ex.id)}
                      >
                        Wechseln zu: {ex.useAlt ? ex.name : ex.altName}
                      </button>
                    </div>
                  )}

                  <div className="set-dots">
                    {Array.from({ length: ex.sets }).map((_, sIdx) => {
                      const done = Boolean(checks[sIdx]);
                      return (
                        <button
                          key={sIdx}
                          className={`set-btn ${done ? 'done' : ''}`}
                          onClick={() => toggleSetCheck(ex.id, sIdx, ex.sets)}
                        >
                          {done ? '✓ ' : ''}Satz {sIdx + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <button
              className="btn success"
              style={{ marginTop: 10 }}
              onClick={completeActiveWorkout}
            >
              <CheckCircle2 size={18} />
              {activeWorkout.shortTitle} abschließen &amp; loggen
            </button>

            {/* Quick Add Exercise */}
            <form
              onSubmit={addExerciseToActive}
              style={{
                marginTop: 14,
                paddingTop: 12,
                borderTop: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--muted)' }}>
                Neue Übung zu {activeWorkout.shortTitle} hinzufügen
              </div>
              <input
                className="input-field"
                placeholder="Übungsname..."
                value={newExName}
                onChange={(e) => setNewExName(e.target.value)}
              />
              <div className="form-grid-2">
                <input
                  className="input-field"
                  placeholder="Gewicht (z.B. 50 kg)"
                  value={newExWeight}
                  onChange={(e) => setNewExWeight(e.target.value)}
                />
                <input
                  className="input-field"
                  placeholder="Wdh. (z.B. 10-12)"
                  value={newExReps}
                  onChange={(e) => setNewExReps(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input-field"
                  type="number"
                  style={{ width: 90 }}
                  value={newExSets}
                  onChange={(e) => setNewExSets(e.target.value)}
                />
                <button type="submit" className="btn">
                  <Plus size={15} /> Hinzufügen
                </button>
              </div>
            </form>
          </section>

          {state.workoutHistory.length > 0 && (
            <section className="card">
              <div className="eyebrow">Verlauf</div>
              <h2 className="card-title" style={{ marginBottom: 10 }}>
                Letzte Workouts
              </h2>
              {state.workoutHistory.slice(0, 8).map((h) => (
                <div
                  key={h.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 0',
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{h.workoutTitle}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                      {new Date(h.completedAt).toLocaleString('de-DE', {
                        weekday: 'short',
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                  <button
                    className="btn small danger"
                    onClick={() => deleteHistoryEntry(h.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      {/* ================= TAB 3: ERNÄHRUNG ================= */}
      {tab === 'nutrition' && (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <div className="eyebrow">Tagesziele</div>
                <h2 className="card-title">Kalorien &amp; Makros</h2>
              </div>
            </div>

            <div className="chip-row">
              {[
                { label: 'Aufbau (3000)', kcal: 3000, protein: 185, carbs: 360, fat: 85 },
                { label: 'Standard (2800)', kcal: 2800, protein: 180, carbs: 320, fat: 80 },
                { label: 'Defizit (2300)', kcal: 2300, protein: 185, carbs: 225, fat: 65 },
              ].map((p) => (
                <button
                  key={p.label}
                  className="pill-btn"
                  onClick={() =>
                    setState((prev) => ({
                      ...prev,
                      targets: { ...prev.targets, kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat },
                    }))
                  }
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="form-grid-2" style={{ marginBottom: 10 }}>
              <label style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                Basis-Kalorien (kcal)
                <input
                  className="input-field"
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
              <label style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                Protein (g)
                <input
                  className="input-field"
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
              <label style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                Kohlenhydrate (g)
                <input
                  className="input-field"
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
              <label style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                Fett (g)
                <input
                  className="input-field"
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

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.82rem',
                color: '#cbd5e1',
                cursor: 'pointer',
              }}
            >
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
              50 % der synchronisierten Aktiv-Kalorien (über 300 kcal) automatisch anrechnen
            </label>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <div className="eyebrow">Heute geloggt</div>
                <h2 className="card-title">Mahlzeiten ({mealsToday.length})</h2>
              </div>
              <button className="btn small primary" onClick={() => { setTab('today'); setShowMealForm(true); }}>
                <Plus size={14} /> Neu
              </button>
            </div>

            {mealsToday.length === 0 ? (
              <div style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
                Noch keine Mahlzeiten heute erfasst. Synchronisiere mit Apple Health / Yazio oder trage schnell eine Mahlzeit ein.
              </div>
            ) : (
              mealsToday.map((m) => (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '9px 0',
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                      {m.time} Uhr · {m.label}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                      {m.kcal} kcal · P {m.protein}g · C {m.carbs}g · F {m.fat}g
                    </div>
                  </div>
                  <button className="btn small danger" onClick={() => deleteMeal(m.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            )}
          </section>
        </>
      )}

      {/* ================= TAB 4: SYNC & IPHONE SETUP ================= */}
      {tab === 'sync' && (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <div className="eyebrow">Apple Health &amp; Yazio Brücke</div>
                <h2 className="card-title">1-Tap Sync per iOS Kurzbefehl</h2>
              </div>
            </div>
            <p style={{ fontSize: '0.83rem', color: '#cbd5e1', lineHeight: 1.45, marginTop: 0 }}>
              Da SideStore mit kostenloser Apple-ID den direkten HealthKit-Zugriff sperrt, liest dein iPhone-Kurzbefehl <b>GymCoach Sync</b> offiziell deine Yazio-Mahlzeiten &amp; Aktivitäten aus Apple Health und sendet sie direkt an diese App.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="btn primary" onClick={triggerAppleHealthShortcut}>
                <Smartphone size={17} />
                Apple-Health-Kurzbefehl jetzt starten
              </button>
              <button
                className="btn"
                onClick={() => {
                  applySyncPayload(buildDemoSyncPayload(todayISO));
                  setTab('today');
                }}
              >
                <Flame size={16} color="#f59e0b" />
                Demo-Sync laden (Yazio + 8.420 Schritte testen)
              </button>
            </div>
          </section>

          <section className="card">
            <div className="eyebrow">Einmaliges 60-Sekunden-Setup auf dem iPhone</div>
            <h2 className="card-title" style={{ marginBottom: 10 }}>
              So erstellst du „GymCoach Sync“
            </h2>
            <ol style={{ fontSize: '0.82rem', color: '#cbd5e1', paddingLeft: 18, lineHeight: 1.55 }}>
              <li>Öffne auf dem iPhone die App <b>Kurzbefehle</b> → <b>+</b> → Name: <code>GymCoach Sync</code>.</li>
              <li>Füge <b>Health-Beispiele suchen</b> hinzu für: <b>Nahrungsenergie</b>, <b>Protein</b>, <b>Kohlenhydrate</b>, <b>Fett (gesamt)</b>, <b>Schritte</b> &amp; <b>Aktivitätsenergie</b> (Filter: Startdatum ist <i>Heute</i>).</li>
              <li>Baue daraus den URL-Text mit diesem Format:</li>
            </ol>
            <div className="code-box">
              {`gymcoach://sync?kcal=1350&protein=95&carbs=145&fat=35&lastMeal=13:20&steps=8400&activeKcal=450&sleepHours=7.5`}
            </div>
            <ol start={4} style={{ fontSize: '0.82rem', color: '#cbd5e1', paddingLeft: 18, lineHeight: 1.55 }}>
              <li>Füge als letzte Aktion <b>URLs öffnen</b> hinzu → fertig!</li>
              <li><b>Profi-Tipp:</b> Unter <i>Kurzbefehle → Automation → + → App → Wenn „GymCoach“ geöffnet wird</i> sofort ohne Bestätigung <code>GymCoach Sync</code> ausführen lassen!</li>
            </ol>
          </section>

          <section className="card">
            <div className="eyebrow">Direkt-Import (JSON / URL)</div>
            <h2 className="card-title" style={{ marginBottom: 8 }}>
              Sync-Daten manuell einfügen
            </h2>
            <textarea
              className="input-field"
              rows={3}
              placeholder='gymcoach://sync?kcal=900&protein=70&lastMeal=12:30 oder JSON...'
              value={syncInput}
              onChange={(e) => setSyncInput(e.target.value)}
            />
            <button
              className="btn"
              style={{ marginTop: 8 }}
              onClick={() => {
                if (applySyncPayload(syncInput)) {
                  setSyncInput('');
                  setTab('today');
                }
              }}
            >
              <Activity size={16} /> Importieren
            </button>
          </section>
        </>
      )}

      {/* Bottom Tab Navigation */}
      <nav className="bottom-nav">
        <div className="bottom-nav-inner">
          <button className={`nav-item ${tab === 'today' ? 'active' : ''}`} onClick={() => setTab('today')}>
            <Flame size={20} />
            Heute
          </button>
          <button className={`nav-item ${tab === 'training' ? 'active' : ''}`} onClick={() => setTab('training')}>
            <Dumbbell size={20} />
            Training
          </button>
          <button className={`nav-item ${tab === 'nutrition' ? 'active' : ''}`} onClick={() => setTab('nutrition')}>
            <Utensils size={20} />
            Ernährung
          </button>
          <button className={`nav-item ${tab === 'sync' ? 'active' : ''}`} onClick={() => setTab('sync')}>
            <Settings size={20} />
            iPhone Sync
          </button>
        </div>
      </nav>
    </div>
  );
}
