import { useEffect, useMemo, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  CASIO_THEME_PRESETS,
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
import { pullStateFromGist, pushStateToGist } from './lib/cloudSync';
import type {
  AppState,
  CaffeineEntry,
  CasioThemeConfig,
  FoodCategory,
  FoodSourceItem,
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
      muscleTargets: { ...initial.muscleTargets, ...(parsed.muscleTargets || {}) },
      caffeineLogs: Array.isArray(parsed.caffeineLogs) ? parsed.caffeineLogs : [],
      alcoholLogs: Array.isArray(parsed.alcoholLogs) ? parsed.alcoholLogs : [],
      disciplineLogs: Array.isArray(parsed.disciplineLogs) ? parsed.disciplineLogs : [],
      vitaminDLogs: Array.isArray(parsed.vitaminDLogs) ? parsed.vitaminDLogs : [],
      sleepLogs: Array.isArray(parsed.sleepLogs) ? parsed.sleepLogs : [],
      hideNutrition: Boolean(parsed.hideNutrition),
      manualMode: Boolean(parsed.manualMode),
      cloudSync: { ...initial.cloudSync, ...(parsed.cloudSync || {}) },
      foodSources:
        Array.isArray(parsed.foodSources) && parsed.foodSources.length > 0
          ? parsed.foodSources
          : initial.foodSources,
      checkedExercises: parsed.checkedExercises || {},
      checkedExtraMuscles: Array.isArray(parsed.checkedExtraMuscles)
        ? parsed.checkedExtraMuscles
        : [],
      health,
      targets: { ...initial.targets, ...(parsed.targets || {}) },
      uiStyle: parsed.uiStyle === 'casio-lcd' ? 'casio-lcd' : 'tactical',
      casioTheme: { ...initial.casioTheme, ...(parsed.casioTheme || {}) },
      theme: { ...initial.theme, ...(parsed.theme || {}) },
      savedCustomTheme: parsed.savedCustomTheme || null,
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

// Isolated high-frequency Casio clock (HH:MM:SS.cc) + hidden Stopwatch Easter Egg with Lap times
function CasioClock() {
  const [tick, setTick] = useState<Date>(() => new Date());
  const [stwOpen, setStwOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [laps, setLaps] = useState<string[]>([]);

  useEffect(() => {
    const id = window.setInterval(() => setTick(new Date()), 47);
    return () => window.clearInterval(id);
  }, []);

  const currentStwMs = running && startedAt !== null ? elapsedMs + (tick.getTime() - startedAt) : elapsedMs;

  const fmtStw = (ms: number) => {
    const totalCs = Math.floor(Math.max(0, ms) / 10);
    const cs = totalCs % 100;
    const totalSec = Math.floor(totalCs / 100);
    const s = totalSec % 60;
    const m = Math.floor(totalSec / 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  };

  if (stwOpen) {
    return (
      <div>
        <div className="watch-clock" style={{ cursor: 'pointer' }} onClick={() => setStwOpen(false)} title="Zurück zur Uhr">
          {fmtStw(currentStwMs)}
        </div>
        <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
          <button
            className="c-btn solid"
            style={{ padding: '2px 6px', fontSize: '0.72em' }}
            onClick={() => {
              if (running) {
                setElapsedMs(currentStwMs);
                setRunning(false);
                setStartedAt(null);
              } else {
                setStartedAt(Date.now());
                setRunning(true);
              }
            }}
          >
            {running ? 'STOP' : 'START'}
          </button>
          <button
            className="c-btn outline"
            style={{ padding: '2px 6px', fontSize: '0.72em' }}
            onClick={() => setLaps((prev) => [fmtStw(currentStwMs), ...prev].slice(0, 3))}
          >
            LAP
          </button>
          <button
            className="c-btn"
            style={{ padding: '2px 6px', fontSize: '0.72em' }}
            onClick={() => {
              setRunning(false);
              setStartedAt(null);
              setElapsedMs(0);
              setLaps([]);
            }}
          >
            RST
          </button>
          <button
            className="c-btn"
            style={{ padding: '2px 6px', fontSize: '0.72em' }}
            onClick={() => setStwOpen(false)}
          >
            TIME
          </button>
        </div>
        {laps.length > 0 && (
          <div className="dim-text" style={{ marginTop: 3 }}>
            LAPS: {laps.map((l, i) => `L${laps.length - i}:${l}`).join(' | ')}
          </div>
        )}
      </div>
    );
  }

  const hh = String(tick.getHours()).padStart(2, '0');
  const mm = String(tick.getMinutes()).padStart(2, '0');
  const ss = String(tick.getSeconds()).padStart(2, '0');
  const cc = String(Math.floor(tick.getMilliseconds() / 10)).padStart(2, '0');
  return (
    <div
      className="watch-clock"
      style={{ cursor: 'pointer' }}
      onClick={() => setStwOpen(true)}
      title="Tippen für Stoppuhr-Modus (STW)"
    >
      {hh}:{mm}:{ss}
      <span style={{ fontSize: '0.6em', color: 'var(--dim)', marginLeft: 2 }}>.{cc}</span>
    </div>
  );
}

// Discreet mechanical Casio escapement gear next to Dynamic Island — synced to exact clock second
function TickGear({ active, seconds, onClick }: { active: boolean; seconds: number; onClick: () => void }) {
  const deg = (seconds % 24) * 15;
  return (
    <button
      className={`gear-btn ${active ? 'active' : ''}`}
      onClick={onClick}
      aria-label="Setup öffnen"
      title="SETUP"
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="currentColor"
        fillRule="evenodd"
        style={{ transform: `rotate(${deg}deg)` }}
      >
        <path d="M10.3 2h3.4l.5 2.4c.6.2 1.2.4 1.7.7l2-1.4 2.4 2.4-1.4 2c.3.5.5 1.1.7 1.7L22 10.3v3.4l-2.4.5c-.2.6-.4 1.2-.7 1.7l1.4 2-2.4 2.4-2-1.4c-.5.3-1.1.5-1.7.7L13.7 22h-3.4l-.5-2.4c-.6-.2-1.2-.4-1.7-.7l-2 1.4-2.4-2.4 1.4-2c-.3-.5-.5-1.1-.7-1.7L2 13.7v-3.4l2.4-.5c.2-.6.4-1.2.7-1.7l-1.4-2 2.4-2.4 2 1.4c.5-.3 1.1-.5 1.7-.7L10.3 2zm1.7 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" />
      </svg>
    </button>
  );
}

// Authentic Casio watch faceplate strip: 3 equal-height, evenly-spaced, color-matched LCD instruments
function CasioFaceplateStrip({
  recommendedWorkout,
  recommendedStatus,
  recoveryPct,
  seconds,
  nowMinutes,
  onTapNext,
  onRecalibrate,
}: {
  recommendedWorkout: string;
  recommendedStatus: string;
  recoveryPct: number;
  seconds: number;
  nowMinutes: number;
  onTapNext: () => void;
  onRecalibrate: () => void;
}) {
  const angleRad = ((seconds % 60) * 6 - 90) * (Math.PI / 180);
  const hx = (24 + Math.cos(angleRad) * 14).toFixed(1);
  const hy = (24 + Math.sin(angleRad) * 14).toFixed(1);
  const circ = 2 * Math.PI * 17;
  const dashOffset = circ * (1 - Math.min(100, Math.max(0, recoveryPct)) / 100);
  // Exact 5-step sequence synced to top clock second: 0 (all empty) -> 1 -> 2 -> 3 -> 4 -> 0
  const filledBars = seconds % 5;

  // Unlabeled Casio 16-segment day progress bar (07:00 -> 23:00 = 16 hours)
  const dayStart = 7 * 60;
  const dayEnd = 23 * 60;
  const totalSlots = 16;
  const ratio = Math.min(1, Math.max(0, (nowMinutes - dayStart) / (dayEnd - dayStart)));
  const exactFilled = ratio * totalSlots;
  const fullCount = Math.floor(exactFilled);
  const partialPct = Math.round((exactFilled - fullCount) * 100);

  return (
    <div className="casio-faceplate-wrap">
      <div className="casio-fp-meta-row">
        <div className="casio-gold-bars" aria-hidden="true">
          {[1, 2, 3, 4].map((idx) => (
            <span key={idx} className={idx <= filledBars ? 'filled' : ''} />
          ))}
        </div>
        <div />
        <div className="casio-micro-lbl">NEXT OPS</div>
      </div>

      <div className="casio-faceplate">
        <div className="casio-radar-win">
          <svg className="casio-radar-svg" width="42" height="42" viewBox="0 0 48 48">
            <circle cx="24" cy="24" r="19" fill="none" stroke="rgba(22,27,20,0.25)" strokeWidth="1" />
            <circle
              cx="24"
              cy="24"
              r="17"
              fill="none"
              stroke="var(--casio-ink, #151a13)"
              strokeWidth="2.5"
              strokeDasharray={circ}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 24 24)"
            />
            <line x1="24" y1="5" x2="24" y2="43" stroke="rgba(22,27,20,0.38)" strokeWidth="1" />
            <line x1="5" y1="24" x2="43" y2="24" stroke="rgba(22,27,20,0.38)" strokeWidth="1" />
            <line x1="24" y1="24" x2={hx} y2={hy} stroke="var(--casio-ink, #151a13)" strokeWidth="1.7" />
            <circle cx="24" cy="24" r="4.2" fill="var(--casio-ink, #151a13)" />
          </svg>
        </div>

        <div
          className="casio-daybar-win"
          onClick={onRecalibrate}
          title="Tippen um 3D-Winkel neu zu kalibrieren"
          aria-hidden="true"
        >
          <div className="casio-daybar-grid">
            {Array.from({ length: totalSlots }).map((_, i) => {
              const isFull = i < fullCount;
              const isCurrent = i === fullCount && nowMinutes >= dayStart && nowMinutes < dayEnd;
              return (
                <div key={i} className={`casio-day-cell ${isFull ? 'full' : ''}`}>
                  {isCurrent && (
                    <div
                      className="casio-day-cell-part"
                      style={{ height: `${Math.max(18, partialPct)}%` }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="casio-daybar-ticks">
            <span className="major" />
            <span />
            <span className="major" />
            <span />
            <span className="major" />
          </div>
        </div>

        <button type="button" className="casio-mini-win" onClick={onTapNext}>
          <div className="casio-mini-mode">{recommendedWorkout}</div>
          <div className="casio-mini-ops">{recommendedStatus}</div>
        </button>
      </div>
    </div>
  );
}

type GuideKey = 'shortcut' | 'widget' | 'cloud';

interface GuideStep {
  title: string;
  body: string;
  copyLabel?: string;
  copyText?: string;
}

const SETUP_GUIDES: Record<GuideKey, { header: string; steps: GuideStep[] }> = {
  shortcut: {
    header: 'EINRICHTUNG // APPLE HEALTH KURZBEFEHL',
    steps: [
      {
        title: 'YAZIO -> APPLE HEALTH AKTIVIEREN',
        body: 'OEFFNE YAZIO -> PROFIL -> AUTOMATISCHES TRACKING -> APPLE HEALTH AKTIVIEREN (HAEKEN BEI NAHRUNGSENERGIE, PROTEIN, KOHLENHYDRATE, FETT).',
      },
      {
        title: 'KURZBEFEHL AM MAC SIGNIEREN',
        body: 'IM ICLOUD ORDNER "VOM-ASSISTENTEN" LIEGT DIE DATEI GYMCOACH_SYNC_UNSIGNED.SHORTCUT. FUEHRE DIESEN BEFEHL IM MAC-TERMINAL AUS:',
        copyLabel: 'MAC-BEFEHL KOPIEREN',
        copyText:
          'cd ~/Library/Mobile\\ Documents/com~apple~CloudDocs/Vom-Assistenten && shortcuts sign --mode anyone -i "GymCoach_Sync_unsigned.shortcut" -o "GymCoach Sync.shortcut" && open "GymCoach Sync.shortcut"',
      },
      {
        title: 'KURZBEFEHL HINZUFUEGEN',
        body: 'KLICKE AM MAC AUF "KURZBEFEHL HINZUFUEGEN". UEBER ICLOUD ERSCHEINT "GYMCOACH SYNC" NACH WENIGEN SEKUNDEN AUCH AUF DEINEM IPHONE.',
      },
      {
        title: '1X TESTEN & RECHTE GEBEN',
        body: 'STARTET "GYMCOACH SYNC" EINMAL IN DER KURZBEFEHLE-APP UND ERLAUBE DEN ZUGRIFF AUF APPLE HEALTH. DANACH OEFFNET SICH UNIT-88 MIT DEINEN DATEN.',
      },
      {
        title: 'VOLLAUTOMATIK BEIM OEFFNEN',
        body: 'KURZBEFEHLE -> AUTOMATION -> + -> APP "UNIT-88" (WIRD GEOEFFNET) -> SOFORT AUSFUEHREN -> "GYMCOACH SYNC" WAEHLEN. FERTIG.',
      },
    ],
  },
  widget: {
    header: 'EINRICHTUNG // CASIO WIDGETS (SCRIPTABLE)',
    steps: [
      {
        title: 'SCRIPTABLE AUS DEM APP STORE LADEN',
        body: 'LADE DIE KOSTENLOSE APP "SCRIPTABLE" AUS DEM IPHONE APP STORE (NOTWENDIG, WEIL SIDESTORE KEINE EIGENEN SYSTEM-WIDGETS ERLAUBT).',
      },
      {
        title: 'SKRIPT IN SCRIPTABLE-ORDNER LEGEN',
        body: 'OEFFNE DIE DATEIEN-APP -> ICLOUD DRIVE -> VOM-ASSISTENTEN -> UNIT88_CASIO_WIDGETS.JS IN DEN ORDNER ICLOUD DRIVE -> SCRIPTABLE KOPIEREN.',
      },
      {
        title: 'WIDGET AUF HOMESCREEN SETZEN',
        body: 'HOMESCREEN LANGE DRUECKEN -> + -> SCRIPTABLE (KLEIN ODER MITTEL) -> WIDGET BEARBEITEN -> SCRIPT: UNIT88_CASIO_WIDGETS. PARAMETER: "HUD", "STREAKS" ODER "OPS".',
        copyLabel: 'PARAMETER "STREAKS" KOPIEREN',
        copyText: 'streaks',
      },
      {
        title: 'DATEN AN WIDGET SENDEN',
        body: 'IN UNIT-88 -> SETUP -> CASIO WIDGETS AUF "WIDGET-SNAPSHOT EXPORTIEREN" TIPPEN UND UNIT88_WIDGET.JSON IN ICLOUD DRIVE -> SCRIPTABLE SICHERN.',
      },
    ],
  },
  cloud: {
    header: 'EINRICHTUNG // CLOUD SYNC (IPHONE / IPAD / PC)',
    steps: [
      {
        title: 'GITHUB TOKEN ERSTELLEN',
        body: 'OEFFNE IM BROWSER DEN LINK FUER EIN NEUES CLASSIC TOKEN (EINGELOGGT BEI DEINEM GITHUB-ACCOUNT).',
        copyLabel: 'TOKEN-LINK KOPIEREN',
        copyText: 'https://github.com/settings/tokens/new',
      },
      {
        title: 'NUR DEN HAKEN "GIST" SETZEN',
        body: 'VERGIB EINEN NAMEN (Z.B. UNIT88), SETZE EXPIRATION AUF "NO EXPIRATION", AKTIVIERE NUR DEN HAKEN "GIST" UND KLICKE "GENERATE TOKEN".',
      },
      {
        title: 'ERSTES GERAET VERBINDEN',
        body: 'TOKEN BEI "GITHUB TOKEN" EINFUEGEN, FELD "GIST-ID" LEER LASSEN UND "PUSH TO CLOUD" DRUECKEN. DIE APP LEGT EIN PRIVATES GIST AN UND FUELLT DIE ID SELBST AUS.',
      },
      {
        title: 'IPAD / PC SYNCHRONISIEREN',
        body: 'AUF DEM ZWEITEN GERAET DASSELBE TOKEN + DIESELBE GIST-ID EINTRAGEN UND "PULL FROM CLOUD" DRUECKEN. ALLE DATEN SIND SOFORT IDENTISCH.',
      },
    ],
  },
};

const CAFFEINE_PRESETS = [
  { label: 'MW', mg: 160 },
  { label: 'RB', mg: 80 },
  { label: 'ESPR', mg: 65 },
  { label: 'KAFF', mg: 95 },
  { label: 'BOOST', mg: 200 },
];

function pickNativeIconForTheme(theme: ThemeConfig): string {
  if (theme.preset === 'night-red') return 'IconRed';
  if (theme.preset === 'casio-white') return 'IconWhite';
  if (theme.preset === 'lcd-green') return 'IconGreen';
  if (theme.preset === 'mil-amber') return ''; // Default yellow/amber icon
  // For custom colors, pick closest matching icon variant
  const hex = theme.bg.replace('#', '');
  const rBg = parseInt(hex.slice(0, 2), 16) || 0;
  const gBg = parseInt(hex.slice(2, 4), 16) || 0;
  const bBg = parseInt(hex.slice(4, 6), 16) || 0;
  if (rBg + gBg + bBg > 450) return 'IconWhite';
  const fgHex = theme.fg.replace('#', '');
  const rFg = parseInt(fgHex.slice(0, 2), 16) || 0;
  const gFg = parseInt(fgHex.slice(2, 4), 16) || 0;
  if (gFg > rFg * 1.15) return 'IconGreen';
  if (rFg > 160 && gFg > 100) return ''; // yellow/amber
  return 'IconRed';
}

function syncNativeAppIcon(theme: ThemeConfig) {
  try {
    const wk = (window as unknown as {
      webkit?: { messageHandlers?: { setAppIcon?: { postMessage: (v: string) => void } } };
    }).webkit;
    if (wk?.messageHandlers?.setAppIcon) {
      wk.messageHandlers.setAppIcon.postMessage(pickNativeIconForTheme(theme));
    }
  } catch {
    // Web browser fallback
  }
}

export default function App() {
  const [state, setState] = useState<AppState>(loadState);
  const [tab, setTab] = useState<TabKey>('ops');
  const [prevTab, setPrevTab] = useState<TabKey>('ops');
  const [setupGuide, setSetupGuide] = useState<GuideKey | null>(null);
  const [guideStep, setGuideStep] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  // Caffeine custom input
  const [caffMg, setCaffMg] = useState('');
  const [caffTime, setCaffTime] = useState(() =>
    formatHHMM(new Date().getHours() * 60 + new Date().getMinutes())
  );

  // Manual mode inputs (only visible when manualMode === true)
  const [manSleepScore, setManSleepScore] = useState('');
  const [manSleepHours, setManSleepHours] = useState('');
  const [manMealLabel, setManMealLabel] = useState('');
  const [manMealKcal, setManMealKcal] = useState('');
  const [manMealP, setManMealP] = useState('');
  const [manMealC, setManMealC] = useState('');
  const [manMealF, setManMealF] = useState('');

  const addManualSleep = (e: React.FormEvent) => {
    e.preventDefault();
    const sc = Math.min(100, Math.max(1, Number(manSleepScore) || 0));
    const hrs = Number(manSleepHours) || 0;
    if (sc <= 0) return;
    setState((prev) => ({
      ...prev,
      sleepLogs: mergeSleepRecords(prev.sleepLogs, [
        { date: todayISO, score: sc, hours: hrs, source: 'sync' },
      ]),
      health: { ...prev.health, sleepScore: sc, sleepHours: hrs },
    }));
    setManSleepScore('');
    setManSleepHours('');
    flashStatus(`SLEEP LOGGED: ${sc} (${hrs}H)`);
  };

  const addManualMeal = (e: React.FormEvent) => {
    e.preventDefault();
    const kcal = Number(manMealKcal) || 0;
    const protein = Number(manMealP) || 0;
    if (kcal <= 0 && protein <= 0) return;
    setState((prev) => ({
      ...prev,
      meals: [
        ...prev.meals,
        {
          id: `man-${Date.now()}`,
          date: todayISO,
          time: formatHHMM(nowMinutes),
          label: (manMealLabel.trim() || 'RATION').toUpperCase(),
          kcal,
          protein,
          carbs: Number(manMealC) || 0,
          fat: Number(manMealF) || 0,
          source: 'manual',
        },
      ],
    }));
    setManMealLabel('');
    setManMealKcal('');
    setManMealP('');
    setManMealC('');
    setManMealF('');
    flashStatus(`RATION LOGGED: ${kcal}KC`);
  };

  // Sync paste box
  const [syncInput, setSyncInput] = useState('');

  // RATION custom food settings sub-page
  const [rationSettingsOpen, setRationSettingsOpen] = useState(false);
  const [foodCat, setFoodCat] = useState<FoodCategory>('protein');
  const [foodName, setFoodName] = useState('');
  const [foodKcal, setFoodKcal] = useState('');
  const [foodP, setFoodP] = useState('');
  const [foodC, setFoodC] = useState('');
  const [foodF, setFoodF] = useState('');

  // Quick Cardio check-off mode in TRAIN
  const [cardioMode, setCardioMode] = useState(false);
  const [cardioType, setCardioType] = useState('LAUFEN');
  const [cardioDurationMin, setCardioDurationMin] = useState('30');

  const logCardioSession = () => {
    const mins = Math.max(1, Number(cardioDurationMin) || 30);
    setState((prev) => ({
      ...prev,
      health: {
        ...prev.health,
        cardioMinutes: prev.health.cardioMinutes + mins,
      },
      workoutHistory: [
        {
          id: `cardio-${Date.now()}`,
          workoutId: 'cardio',
          workoutTitle: `CARDIO [${cardioType} ${mins}M]`,
          completedAt: new Date().toISOString(),
        },
        ...prev.workoutHistory,
      ],
    }));
    setCardioMode(false);
    flashStatus(`CARDIO LOGGED: ${cardioType} (${mins} MIN)`);
  };
  // TRAIN plan editor sub-page
  const [trainSettingsOpen, setTrainSettingsOpen] = useState(false);
  const [editExName, setEditExName] = useState('');
  const [editExSets, setEditExSets] = useState('3');
  const [editExReps, setEditExReps] = useState('12-10-8');
  const [editExWeight, setEditExWeight] = useState('');

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    window.clearTimeout((window as unknown as { __gcToast?: number }).__gcToast);
    (window as unknown as { __gcToast?: number }).__gcToast = window.setTimeout(
      () => setStatusMsg(null),
      3200
    );
  };

  useEffect(() => {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios') {
      document.documentElement.classList.add('is-ios-native');
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const isLcd = state.uiStyle === 'casio-lcd';
    root.classList.toggle('ui-casio-lcd', isLcd);
    root.style.setProperty('--bg', state.theme.bg);
    root.style.setProperty('--panel', state.theme.panel);
    root.style.setProperty('--fg', state.theme.fg);
    root.style.setProperty('--dim', state.theme.dim);
    root.style.setProperty('--line', state.theme.line);
    root.style.setProperty('--font-size', `${state.theme.fontSizePx}px`);
    root.style.setProperty('--casio-lcd', state.casioTheme.lcdBg);
    root.style.setProperty('--casio-ink', state.casioTheme.ink);
    root.style.setProperty('--casio-a1', state.casioTheme.accent1);
    root.style.setProperty('--casio-a2', state.casioTheme.accent2);
    root.style.setProperty('--casio-a3', state.casioTheme.accent3);
    root.style.setProperty('--casio-a4', state.casioTheme.accent4);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', isLcd ? '#080908' : state.theme.bg);
    syncNativeAppIcon(state.theme);
  }, [state.theme, state.uiStyle, state.casioTheme]);

  const recalibrateLcdTilt = () => {
    const nativeTilt = (
      window as unknown as {
        webkit?: { messageHandlers?: { lcdTilt?: { postMessage: (cmd: string) => void } } };
      }
    ).webkit?.messageHandlers?.lcdTilt;
    if (nativeTilt) {
      nativeTilt.postMessage('recalibrate');
    }
    flashStatus('3D-WINKEL NEU KALIBRIERT');
  };

  // Real 3D Casio LCD ink drop-shadow & glass sheen driven by auto-calibrated iPhone CoreMotion tilt
  useEffect(() => {
    const root = document.documentElement;
    if (state.uiStyle !== 'casio-lcd') {
      root.style.removeProperty('--lcd-sx');
      root.style.removeProperty('--lcd-sy');
      root.style.removeProperty('--lcd-bx');
      root.style.removeProperty('--lcd-by');
      root.style.removeProperty('--lcd-sheen-x');
      root.style.removeProperty('--lcd-sheen-y');
      return;
    }

    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;
    let rafId = 0;
    let lastAppliedX = 99;
    let lastAppliedY = 99;
    let webBaseGamma: number | null = null;
    let webBaseBeta: number | null = null;
    let webHighTiltStart: number | null = null;

    const applyVars = (nx: number, ny: number) => {
      // Resting posture (0, 0) casts a subtle classy Casio drop shadow directly beneath the text;
      // tilting the phone shifts the shadow in 3D like real recessed LCD glass.
      const sx = (1.25 - nx * 3.1).toFixed(2);
      const sy = (1.75 - ny * 3.1).toFixed(2);
      const bx = (2.3 - nx * 3.3).toFixed(2);
      const by = (3.1 - ny * 3.3).toFixed(2);
      const sheenX = (30 + nx * 28).toFixed(1);
      const sheenY = (18 + ny * 24).toFixed(1);
      root.style.setProperty('--lcd-sx', `${sx}px`);
      root.style.setProperty('--lcd-sy', `${sy}px`);
      root.style.setProperty('--lcd-bx', `${bx}px`);
      root.style.setProperty('--lcd-by', `${by}px`);
      root.style.setProperty('--lcd-sheen-x', `${sheenX}%`);
      root.style.setProperty('--lcd-sheen-y', `${sheenY}%`);
    };

    applyVars(0, 0);

    const tick = () => {
      curX += (targetX - curX) * 0.16;
      curY += (targetY - curY) * 0.16;
      if (Math.abs(curX - lastAppliedX) > 0.004 || Math.abs(curY - lastAppliedY) > 0.004) {
        applyVars(curX, curY);
        lastAppliedX = curX;
        lastAppliedY = curY;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    const win = window as unknown as {
      __onLcdTilt?: (nx: number, ny: number) => void;
      webkit?: { messageHandlers?: { lcdTilt?: { postMessage: (cmd: string) => void } } };
    };
    win.__onLcdTilt = (nx: number, ny: number) => {
      targetX = Math.max(-1, Math.min(1, nx));
      targetY = Math.max(-1, Math.min(1, ny));
    };

    const nativeTilt = win.webkit?.messageHandlers?.lcdTilt;
    if (nativeTilt) {
      nativeTilt.postMessage('start');
    }

    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.gamma === null || e.beta === null) return;
      if (webBaseGamma === null || webBaseBeta === null) {
        webBaseGamma = e.gamma;
        webBaseBeta = e.beta;
        return;
      }
      const dg = e.gamma - webBaseGamma;
      const db = e.beta - webBaseBeta;
      const mag = Math.hypot(dg, db);
      const ts = performance.now();
      if (mag > 14) {
        if (webHighTiltStart !== null && ts - webHighTiltStart >= 5000) {
          webBaseGamma = e.gamma;
          webBaseBeta = e.beta;
          webHighTiltStart = null;
          targetX = 0;
          targetY = 0;
          return;
        }
        if (webHighTiltStart === null) webHighTiltStart = ts;
      } else {
        webHighTiltStart = null;
      }
      targetX = Math.max(-1, Math.min(1, dg / 28));
      targetY = Math.max(-1, Math.min(1, db / 28));
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      targetX = Math.max(-1, Math.min(1, (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2));
      targetY = Math.max(-1, Math.min(1, (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2));
    };

    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('deviceorientation', onOrientation);
      window.removeEventListener('pointermove', onPointerMove);
      delete win.__onLcdTilt;
      if (nativeTilt) {
        nativeTilt.postMessage('stop');
      }
    };
  }, [state.uiStyle]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  // Phase-locked to the exact top of every wall-clock second (SS.00) so bars, radar & gear tick in perfect lockstep with CasioClock
  useEffect(() => {
    let timerId = 0;
    const scheduleNext = () => {
      const delay = 1005 - (Date.now() % 1000);
      timerId = window.setTimeout(() => {
        setNow(new Date());
        scheduleNext();
      }, delay);
    };
    scheduleNext();
    return () => window.clearTimeout(timerId);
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
        meals: parsed.meals.length > 0 ? [...otherDaysMeals, ...parsed.meals] : prev.meals,
        bodyWeightKg: parsed.bodyWeightKg ?? prev.bodyWeightKg,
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
    CapApp.getLaunchUrl()
      .then((launch) => {
        if (launch?.url && launch.url.includes('sync')) {
          applySyncPayload(launch.url);
        }
      })
      .catch(() => {});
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
    () =>
      recommendWorkouts(
        state.templates,
        state.workoutHistory,
        state.health,
        now,
        state.muscleTargets
      ),
    [state.templates, state.workoutHistory, state.health, now, state.muscleTargets]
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
        foodSources: state.foodSources,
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
      state.foodSources,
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

  // Weekly Vitamin D (every 7 days)
  const lastVitDIso = state.vitaminDLogs[0]?.timestamp || null;
  const vitDDaysSince = lastVitDIso
    ? Math.floor(Math.max(0, now.getTime() - new Date(lastVitDIso).getTime()) / 86_400_000)
    : null;
  const vitDDue = vitDDaysSince === null || vitDDaysSince >= 7;
  const vitDDaysLeft = vitDDaysSince === null ? 0 : Math.max(0, 7 - vitDDaysSince);

  const takeVitaminD = () => {
    setState((prev) => ({
      ...prev,
      vitaminDLogs: [
        { id: `vitd-${Date.now()}`, timestamp: new Date().toISOString() },
        ...prev.vitaminDLogs,
      ],
    }));
    flashStatus('VITAMIN D ABGEHAKT // NAECHSTE IN 7 TAGEN');
  };

  const undoVitaminD = () => {
    if (state.vitaminDLogs.length === 0) return;
    setState((prev) => ({
      ...prev,
      vitaminDLogs: prev.vitaminDLogs.slice(1),
    }));
    flashStatus('VITAMIN D UNDO');
  };

  const addFoodSource = (e: React.FormEvent) => {
    e.preventDefault();
    if (!foodName.trim()) return;
    const item: FoodSourceItem = {
      id: `food-${Date.now()}`,
      name: foodName.trim().toUpperCase(),
      category: foodCat,
      kcalPer100g: Number(foodKcal) || 0,
      proteinPer100g: Number(foodP) || 0,
      carbsPer100g: Number(foodC) || 0,
      fatPer100g: Number(foodF) || 0,
    };
    setState((prev) => ({ ...prev, foodSources: [...prev.foodSources, item] }));
    setFoodName('');
    setFoodKcal('');
    setFoodP('');
    setFoodC('');
    setFoodF('');
    flashStatus(`ADDED: ${item.name}`);
  };

  const deleteFoodSource = (id: string) => {
    setState((prev) => ({
      ...prev,
      foodSources: prev.foodSources.filter((f) => f.id !== id),
    }));
  };

  const moveTemplateExercise = (workoutId: string, exIdx: number, dir: -1 | 1) => {
    setState((prev) => ({
      ...prev,
      templates: prev.templates.map((t) => {
        if (t.id !== workoutId) return t;
        const target = exIdx + dir;
        if (target < 0 || target >= t.exercises.length) return t;
        const next = [...t.exercises];
        const [item] = next.splice(exIdx, 1);
        next.splice(target, 0, item);
        return { ...t, exercises: next };
      }),
    }));
  };

  const updateTemplateExercise = (
    workoutId: string,
    exId: string,
    patch: Partial<{ name: string; sets: number; reps: string; weight: string; note: string }>
  ) => {
    setState((prev) => ({
      ...prev,
      templates: prev.templates.map((t) =>
        t.id !== workoutId
          ? t
          : {
              ...t,
              exercises: t.exercises.map((ex) => (ex.id === exId ? { ...ex, ...patch } : ex)),
            }
      ),
    }));
  };

  const deleteTemplateExercise = (workoutId: string, exId: string) => {
    setState((prev) => ({
      ...prev,
      templates: prev.templates.map((t) =>
        t.id !== workoutId ? t : { ...t, exercises: t.exercises.filter((e) => e.id !== exId) }
      ),
    }));
  };

  const addTemplateExercise = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editExName.trim()) return;
    const setsNum = Math.max(1, Number(editExSets) || 3);
    setState((prev) => ({
      ...prev,
      templates: prev.templates.map((t) =>
        t.id !== activeWorkout.id
          ? t
          : {
              ...t,
              exercises: [
                ...t.exercises,
                {
                  id: `${t.id}-${Date.now()}`,
                  name: editExName.trim().toUpperCase(),
                  sets: setsNum,
                  reps: editExReps.trim() || '10',
                  weight: editExWeight.trim() || 'BW',
                  setPlan: [],
                  tag: 'fest',
                },
              ],
            }
      ),
    }));
    setEditExName('');
    setEditExWeight('');
    flashStatus('UEBUNG HINZUGEFUEGT');
  };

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
      // Only update live preview colors — NEVER overwrite savedCustomTheme automatically!
      theme: { ...prev.theme, [key]: value },
    }));
  };

  const handleCustomThemeClick = () => {
    setState((prev) => {
      if (prev.savedCustomTheme) {
        return {
          ...prev,
          theme: { ...prev.savedCustomTheme, preset: 'custom' },
        };
      }
      const snapshot: ThemeConfig = { ...prev.theme, preset: 'custom' };
      return {
        ...prev,
        theme: snapshot,
        savedCustomTheme: snapshot,
      };
    });
    flashStatus(state.savedCustomTheme ? 'CUSTOM PROFIL GELADEN' : 'CUSTOM PROFIL GESPEICHERT');
  };

  const saveCurrentToCustom = () => {
    setState((prev) => {
      const snapshot: ThemeConfig = { ...prev.theme, preset: 'custom' };
      return {
        ...prev,
        theme: snapshot,
        savedCustomTheme: snapshot,
      };
    });
    flashStatus('AKTUELLE FARBEN IN CUSTOM GESPEICHERT');
  };

  const resetCustomTheme = () => {
    setState((prev) => ({
      ...prev,
      savedCustomTheme: null,
      theme: { ...THEME_PRESETS['night-red'], fontSizePx: prev.theme.fontSizePx },
    }));
    flashStatus('CUSTOM PROFIL GELOESCHT');
  };

  const dayCode = now
    .toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })
    .toUpperCase();

  const exportJsonFile = async (filename: string, data: unknown): Promise<'native' | 'share' | 'download'> => {
    const json = JSON.stringify(data, null, 2);
    const nativeShare = (
      window as unknown as {
        webkit?: { messageHandlers?: { shareFile?: { postMessage: (msg: unknown) => void } } };
      }
    ).webkit?.messageHandlers?.shareFile;

    if (nativeShare) {
      nativeShare.postMessage({ filename, content: json });
      return 'native';
    }

    try {
      const file = new File([json], filename, { type: 'application/json' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
        await nav.share({ files: [file], title: filename });
        return 'share';
      }
    } catch {
      // Fall through to Blob download
    }

    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
    return 'download';
  };

  const exportWidgetSnapshot = async () => {
    const preSlot = mealPlan.timeline.find((s) => s.type === 'pre_meal' || s.type === 'urgent_pre');
    const payload = {
      nextWorkout: activeWorkout.shortTitle,
      deployTime: state.isRestDay ? 'OFF' : formatHHMM(currentGymMins),
      preFuelTime: preSlot ? preSlot.time : '--:--',
      remKcal: mealPlan.remaining.kcal,
      protoXDays: disciplineStreak.days,
      ethanolDays: alcoholStreak.days,
      caffTodayMg: trackData.todayTotalMg,
      caffAt2300Mg: trackData.estimatedAt2300Mg,
      sleepAvg3d: trackData.sleepScoreAvg3d ?? '--',
      vitDDue,
      themeBg: state.theme.bg,
      themeFg: state.theme.fg,
      themeDim: state.theme.dim,
      casioLcdBg: state.casioTheme.lcdBg,
      casioInk: state.casioTheme.ink,
      casioAccent1: state.casioTheme.accent1,
      casioAccent2: state.casioTheme.accent2,
      casioAccent3: state.casioTheme.accent3,
      casioAccent4: state.casioTheme.accent4,
    };
    const mode = await exportJsonFile('unit88_widget.json', payload);
    if (mode === 'native' || mode === 'share') {
      flashStatus('TEILEN OEFFNET -> "IN DATEIEN SICHERN" -> SCRIPTABLE');
    } else {
      flashStatus('WIDGET-SNAPSHOT EXPORTIERT (unit88_widget.json)');
    }
  };

  const handleCloudPush = async () => {
    flashStatus('CLOUD PUSH...');
    const res = await pushStateToGist(state.cloudSync, state);
    if (!res.ok) {
      flashStatus(`CLOUD ERR: ${res.error}`);
      return;
    }
    setState((prev) => ({
      ...prev,
      cloudSync: {
        ...prev.cloudSync,
        enabled: true,
        gistId: res.gistId || prev.cloudSync.gistId,
        lastSyncedAt: new Date().toISOString(),
      },
    }));
    flashStatus(`CLOUD PUSH OK // GIST ${res.gistId?.slice(0, 8)}`);
  };

  const handleCloudPull = async () => {
    flashStatus('CLOUD PULL...');
    const res = await pullStateFromGist(state.cloudSync);
    if (!res.ok || !res.state) {
      flashStatus(`CLOUD ERR: ${res.error}`);
      return;
    }
    setState((prev) => ({
      ...prev,
      ...res.state,
      cloudSync: { ...prev.cloudSync, lastSyncedAt: new Date().toISOString() },
    }));
    flashStatus('CLOUD PULL OK // DATEN SYNCHRONISIERT');
  };

  const exportFullBackup = async () => {
    const safe = { ...state, cloudSync: { ...state.cloudSync, token: '' } };
    const mode = await exportJsonFile(`unit88_backup_${todayISO}.json`, safe);
    if (mode === 'native' || mode === 'share') {
      flashStatus('TEILEN OEFFNET -> "IN DATEIEN SICHERN"');
    } else {
      flashStatus('BACKUP EXPORTIERT');
    }
  };

  const toggleSetup = () => {
    setSetupGuide(null);
    setGuideStep(0);
    if (tab === 'setup') {
      setTab(prevTab === 'setup' ? 'ops' : prevTab);
    } else {
      setPrevTab(tab);
      setTab('setup');
    }
  };

  const openGuide = (key: GuideKey) => {
    setSetupGuide(key);
    setGuideStep(0);
  };

  const copyGuideText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      flashStatus('KOPIERT IN ZWISCHENABLAGE');
    } catch {
      flashStatus('BITTE MANUELL MARKIEREN & KOPIEREN');
    }
  };

  const setCasioPreset = (preset: Exclude<CasioThemeConfig['preset'], 'custom'>) => {
    setState((prev) => ({
      ...prev,
      casioTheme: { ...CASIO_THEME_PRESETS[preset] },
    }));
    flashStatus(`CASIO LCD: ${preset.toUpperCase()}`);
  };

  const updateCasioColor = (key: 'lcdBg' | 'ink' | 'accent1' | 'accent2' | 'accent3' | 'accent4', val: string) => {
    setState((prev) => ({
      ...prev,
      casioTheme: { ...prev.casioTheme, preset: 'custom', [key]: val },
    }));
  };

  // Horizontal 30-min dial range: 06:00 (360) -> 23:00 (1380)
  const dialMin = 360;
  const dialMax = 1380;
  const currentGymMins = Math.min(
    dialMax,
    Math.max(dialMin, Math.round(parseHHMM(state.gymTime) / 30) * 30)
  );
  const dialSlots = Array.from({ length: (dialMax - dialMin) / 30 + 1 }, (_, i) => dialMin + i * 30);

  const avgRecoveryPct = Math.round(
    engine.muscleStats.reduce((sum, m) => sum + m.recoveryPercent, 0) /
      Math.max(1, engine.muscleStats.length)
  );
  const algoNextLabel = engine.restRecommended
    ? 'REST'
    : topRec?.workout.shortTitle || activeWorkout.shortTitle;
  const algoNextStatus = engine.alreadyTrainedToday
    ? 'DONE'
    : engine.restRecommended
      ? 'DELOAD'
      : (topRec?.status || 'OPTIMAL').toUpperCase();

  const telemetryStrip = (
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
        <span className="lcd-lbl">{state.hideNutrition ? 'ETHANOL' : 'REM-KC'}</span>
        <span className="lcd-val">
          {state.hideNutrition ? `${alcoholStreak.days}D` : mealPlan.remaining.kcal}
        </span>
      </div>
    </div>
  );

  return (
    <div className="casio-shell">
      <div className="screen-bezel-frame" aria-hidden="true" />
      {/* Always-Pinned Top Casio Bar — Clock on left, Dynamic Island gap, rotating Setup gear + BW/Date on right */}
      <header className="watch-top-pinned">
        <div className="island-bar">
          <div className="island-left">
            <CasioClock />
          </div>
          <div className="island-gap">
            <span className="watch-brand" style={{ opacity: 0.55 }}>GYM-OPS</span>
          </div>
          <div className="island-right">
            <TickGear active={tab === 'setup'} seconds={now.getSeconds()} onClick={toggleSetup} />
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.86em' }}>BW:{state.bodyWeightKg}KG</div>
              <div className="dim-text" style={{ fontSize: '0.72em' }}>{dayCode}</div>
            </div>
          </div>
        </div>
      </header>

      {/* In CASIO LCD 3000 mode, Faceplate Strip + Telemetry Strip stay FIXED at the top while only the lower LCD viewport scrolls */}
      {state.uiStyle === 'casio-lcd' && (
        <div className="casio-top-fixed">
          <CasioFaceplateStrip
            recommendedWorkout={algoNextLabel}
            recommendedStatus={algoNextStatus}
            recoveryPct={avgRecoveryPct}
            seconds={now.getSeconds()}
            nowMinutes={nowMinutes}
            onTapNext={() => {
              if (!engine.restRecommended && topRec) {
                setState((prev) => ({
                  ...prev,
                  isRestDay: false,
                  selectedWorkoutId: topRec.workout.id,
                }));
              }
              setTab('train');
            }}
            onRecalibrate={recalibrateLcdTilt}
          />
          {telemetryStrip}
        </div>
      )}

      <div className={state.uiStyle === 'casio-lcd' ? 'casio-lcd-viewport' : 'casio-scroll-host'}>
      <div className="casio-scroll">
      {statusMsg && <div className="toast-bar">&gt; {statusMsg}</div>}

      {/* In TACTICAL OLED mode, keep Telemetry Strip inside scroll flow as before */}
      {state.uiStyle !== 'casio-lcd' && telemetryStrip}

      {/* ================= TAB 1: OPS ================= */}
      {tab === 'ops' && (
        <div className="landscape-grid">
          <div>
          {vitDDue && (
            <div className="alert-box inverted" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div>
                <div className="alert-title">VITAMIN D FAELLIG [7D ZYKLUS]</div>
                <div>
                  {vitDDaysSince === null
                    ? 'NOCH NICHT ABGEHAKT'
                    : `LETZTE EINNAHME VOR ${vitDDaysSince} TAGEN`}
                </div>
              </div>
              <button
                className="c-btn"
                style={{ background: 'var(--bg)', color: 'var(--fg)', borderColor: 'var(--bg)', whiteSpace: 'nowrap' }}
                onClick={takeVitaminD}
              >
                [X] GENOMMEN
              </button>
            </div>
          )}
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

              {engine.restRecommended && engine.restReason && (
                <div className="alert-box inverted">
                  <div className="alert-title">REST EMPFOHLEN // DELOAD</div>
                  <div>{engine.restReason}</div>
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
          </div>

          {/* RATION TIMING (Auto-Synced Only, hidden when hideNutrition is enabled) */}
          {!state.hideNutrition && (
          <div>
          <section className="module">
            <div className="module-head">
              <span>RATION TIMING // FUEL WINDOW</span>
              <span>AUTO-SYNC</span>
            </div>
            <div className="module-body">
              <div className="dial-wrap">
                <div className="dial-readout-row">
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    <span className="dim-text">DEPLOY:</span>
                    <span className="dial-time-big">
                      {state.isRestDay ? 'OFF' : formatHHMM(currentGymMins)}
                    </span>
                  </div>
                  <button
                    className={`c-btn ${state.isRestDay ? 'active' : ''}`}
                    style={{ padding: '2px 6px', fontSize: '0.75em' }}
                    onClick={() => setState((prev) => ({ ...prev, isRestDay: !prev.isRestDay }))}
                  >
                    {state.isRestDay ? 'ON' : 'REST'}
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
                    aria-label="Gym Uhrzeit"
                    className="dial-range-invisible"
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
          </div>
          )}
        </div>
      )}

      {/* ================= TAB 2: TRAIN (SIMPLE CHECK-OFF ONLY + EXTRA MUSCLES) ================= */}
      {tab === 'train' && !trainSettingsOpen && (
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
                    className={`c-btn ${!cardioMode && activeWorkout.id === t.id ? 'active' : ''}`}
                    onClick={() => {
                      setCardioMode(false);
                      setState((prev) => ({
                        ...prev,
                        selectedWorkoutId: t.id,
                        checkedExtraMuscles: [],
                      }));
                    }}
                  >
                    {t.shortTitle}
                  </button>
                ))}
                <button
                  className={`c-btn ${cardioMode ? 'active' : 'outline'}`}
                  onClick={() => setCardioMode((v) => !v)}
                >
                  CARDIO
                </button>
              </div>

              {cardioMode ? (
                <div style={{ marginTop: 6 }}>
                  <div className="lcd-grid-4" style={{ marginBottom: 8 }}>
                    <div className="lcd-cell">
                      <span className="lcd-lbl">AKTIV-MIN</span>
                      <span className="lcd-val">{state.health.cardioMinutes}M</span>
                    </div>
                    <div className="lcd-cell">
                      <span className="lcd-lbl">AKTIV-KC</span>
                      <span className="lcd-val">{state.health.activeKcal}</span>
                    </div>
                    <div className="lcd-cell">
                      <span className="lcd-lbl">STEPS</span>
                      <span className="lcd-val">{state.health.steps}</span>
                    </div>
                    <div className="lcd-cell">
                      <span className="lcd-lbl">SOURCE</span>
                      <span className="lcd-val">G-HLTH</span>
                    </div>
                  </div>
                  <div className="dim-text" style={{ marginBottom: 4 }}>
                    CARDIO-TYP &amp; DAUER (AUTO-SYNC VIA GOOGLE HEALTH + MANUELL):
                  </div>
                  <div className="btn-row">
                    {['LAUFEN', 'RAD', 'TREPPE', 'HIIT', 'WALK'].map((ct) => (
                      <button
                        key={ct}
                        className={`c-btn ${cardioType === ct ? 'active' : 'outline'}`}
                        onClick={() => setCardioType(ct)}
                      >
                        {ct}
                      </button>
                    ))}
                  </div>
                  <div className="dial-wrap" style={{ marginTop: 4 }}>
                    <div className="dial-readout-row">
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                        <span className="dim-text">DAUER [5M STEP]:</span>
                        <span className="dial-time-big">{cardioDurationMin} MIN</span>
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="c-btn"
                          style={{ padding: '2px 6px', fontSize: '0.75em' }}
                          onClick={() =>
                            setCardioDurationMin(String(Math.max(5, (Number(cardioDurationMin) || 30) - 5)))
                          }
                        >
                          -5
                        </button>
                        <button
                          className="c-btn"
                          style={{ padding: '2px 6px', fontSize: '0.75em' }}
                          onClick={() =>
                            setCardioDurationMin(String(Math.min(120, (Number(cardioDurationMin) || 30) + 5)))
                          }
                        >
                          +5
                        </button>
                      </div>
                    </div>
                    <div className="dial-track-box">
                      <div className="dial-ticks">
                        {Array.from({ length: 24 }, (_, i) => (i + 1) * 5).map((m) => (
                          <div
                            key={m}
                            className={`dial-tick ${m % 15 === 0 ? 'major' : ''} ${
                              Number(cardioDurationMin) === m ? 'active' : ''
                            }`}
                          />
                        ))}
                      </div>
                      <input
                        type="range"
                        aria-label="Cardio Minuten"
                        className="dial-range-invisible"
                        min={5}
                        max={120}
                        step={5}
                        value={Number(cardioDurationMin) || 30}
                        onChange={(e) => setCardioDurationMin(e.target.value)}
                      />
                    </div>
                  </div>
                  <button className="c-btn solid full" onClick={logCardioSession}>
                    [X] CARDIO ABSCHLIESSEN [{cardioType} // {cardioDurationMin}M]
                  </button>
                </div>
              ) : (
                <>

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
                </>
              )}
            </div>
          </section>

          <section className="module">
            <div className="module-head">
              <span>7D LOAD MATRIX [CUSTOM TARGETS]</span>
              <span>ROLLING</span>
            </div>
            <div className="module-body">
              {engine.muscleStats.map((ms) => (
                <div key={ms.muscle} style={{ marginBottom: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84em' }}>
                    <span>{ms.label}</span>
                    <span>
                      {ms.hits7d.toFixed(1)}/{ms.target.toFixed(1)}X //{' '}
                      {ms.hoursSinceLast === null ? 'READY' : `${ms.hoursSinceLast}H`}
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

          <button
            className="c-btn outline full"
            style={{ marginBottom: 10 }}
            onClick={() => setTrainSettingsOpen(true)}
          >
            TRAIN-EINSTELLUNGEN [PLAN BEARBEITEN] &gt;
          </button>
        </>
      )}

      {/* ================= TAB 2B: TRAIN-EINSTELLUNGEN (TARGETS + FULL PLAN EDITOR) ================= */}
      {tab === 'train' && trainSettingsOpen && (
        <>
          <section className="module">
            <div className="module-head">
              <span>WOCHEN-TARGETS PRO MUSKEL</span>
              <button className="c-btn outline" onClick={() => setTrainSettingsOpen(false)}>
                &lt; ZURUECK
              </button>
            </div>
            <div className="module-body">
              <div className="btn-row">
                <button
                  className="c-btn outline"
                  onClick={() =>
                    setState((prev) => ({
                      ...prev,
                      muscleTargets: {
                        chest: 2,
                        shoulders: 2,
                        back: 2,
                        quads: 2,
                        posterior_legs: 2,
                        calves: 2,
                        biceps: 2,
                        triceps: 2,
                        core: 2,
                      },
                    }))
                  }
                >
                  ALLE 2.0X
                </button>
                <button
                  className="c-btn outline"
                  onClick={() =>
                    setState((prev) => ({
                      ...prev,
                      muscleTargets: {
                        chest: 2,
                        shoulders: 2.5,
                        back: 2,
                        quads: 2,
                        posterior_legs: 2,
                        calves: 2.5,
                        biceps: 2.5,
                        triceps: 2.5,
                        core: 2.5,
                      },
                    }))
                  }
                >
                  GROSS 2X / KLEIN 2.5X
                </button>
              </div>

              {(Object.keys(MUSCLE_META) as MuscleGroup[]).map((m) => {
                const val = state.muscleTargets[m] ?? 2.0;
                return (
                  <div
                    key={m}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '4px 0',
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <span>
                      {MUSCLE_META[m].label}
                      <span className="dim-text">
                        {' '}
                        [{MUSCLE_META[m].isLarge ? 'GROSS' : 'KLEIN'}]
                      </span>
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        className="c-btn"
                        style={{ padding: '2px 7px' }}
                        onClick={() =>
                          setState((prev) => ({
                            ...prev,
                            muscleTargets: {
                              ...prev.muscleTargets,
                              [m]: Math.max(0.5, Number((val - 0.5).toFixed(1))),
                            },
                          }))
                        }
                      >
                        -
                      </button>
                      <span style={{ minWidth: 38, textAlign: 'center', fontWeight: 700 }}>
                        {val.toFixed(1)}X
                      </span>
                      <button
                        className="c-btn"
                        style={{ padding: '2px 7px' }}
                        onClick={() =>
                          setState((prev) => ({
                            ...prev,
                            muscleTargets: {
                              ...prev.muscleTargets,
                              [m]: Math.min(4.0, Number((val + 0.5).toFixed(1))),
                            },
                          }))
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="module">
            <div className="module-head">
              <span>TRAIN-EINSTELLUNGEN // PLAN</span>
              <span>EDITOR</span>
            </div>
          <div className="module-body">
            <div className="btn-row">
              {state.templates.map((t) => (
                <button
                  key={t.id}
                  className={`c-btn ${activeWorkout.id === t.id ? 'active' : 'outline'}`}
                  onClick={() => setState((prev) => ({ ...prev, selectedWorkoutId: t.id }))}
                >
                  {t.shortTitle}
                </button>
              ))}
            </div>

            {activeWorkout.exercises.map((ex, idx) => (
              <div key={ex.id} className="ex-block">
                <div style={{ display: 'flex', gap: 4, marginBottom: 5 }}>
                  <button
                    className="c-btn"
                    style={{ padding: '2px 5px' }}
                    disabled={idx === 0}
                    onClick={() => moveTemplateExercise(activeWorkout.id, idx, -1)}
                  >
                    ^
                  </button>
                  <button
                    className="c-btn"
                    style={{ padding: '2px 5px' }}
                    disabled={idx === activeWorkout.exercises.length - 1}
                    onClick={() => moveTemplateExercise(activeWorkout.id, idx, 1)}
                  >
                    v
                  </button>
                  <input
                    className="c-input"
                    value={ex.name}
                    onChange={(e) =>
                      updateTemplateExercise(activeWorkout.id, ex.id, {
                        name: e.target.value.toUpperCase(),
                      })
                    }
                  />
                  <button
                    className="c-btn"
                    style={{ padding: '2px 6px' }}
                    onClick={() => deleteTemplateExercise(activeWorkout.id, ex.id)}
                  >
                    X
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '52px 1fr 1fr', gap: 4 }}>
                  <input
                    className="c-input"
                    type="number"
                    value={ex.sets}
                    onChange={(e) =>
                      updateTemplateExercise(activeWorkout.id, ex.id, {
                        sets: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                  />
                  <input
                    className="c-input"
                    placeholder="WDH"
                    value={ex.reps}
                    onChange={(e) =>
                      updateTemplateExercise(activeWorkout.id, ex.id, { reps: e.target.value })
                    }
                  />
                  <input
                    className="c-input"
                    placeholder="KG"
                    value={ex.weight}
                    onChange={(e) =>
                      updateTemplateExercise(activeWorkout.id, ex.id, { weight: e.target.value })
                    }
                  />
                </div>
              </div>
            ))}

            <form
              onSubmit={addTemplateExercise}
              style={{
                borderTop: '1px solid var(--line)',
                paddingTop: 8,
                marginTop: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div className="dim-text">+ NEUE UEBUNG FUER {activeWorkout.shortTitle}:</div>
              <input
                className="c-input"
                placeholder="UEBUNGSNAME"
                value={editExName}
                onChange={(e) => setEditExName(e.target.value)}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '52px 1fr 1fr', gap: 4 }}>
                <input
                  className="c-input"
                  type="number"
                  value={editExSets}
                  onChange={(e) => setEditExSets(e.target.value)}
                />
                <input
                  className="c-input"
                  placeholder="WDH (12-10-8)"
                  value={editExReps}
                  onChange={(e) => setEditExReps(e.target.value)}
                />
                <input
                  className="c-input"
                  placeholder="KG (60-70-80)"
                  value={editExWeight}
                  onChange={(e) => setEditExWeight(e.target.value)}
                />
              </div>
              <button type="submit" className="c-btn solid full">
                UEBUNG SPEICHERN
              </button>
            </form>
          </div>
        </section>
        </>
      )}

      {/* ================= TAB 3: RATION (AUTO-SYNCED ONLY + TARGETS + CUSTOM FOOD DB) ================= */}
      {tab === 'ration' && !state.hideNutrition && !rationSettingsOpen && (
        <>
          <section className="module">
            <div className="module-head">
              <span>RATION SPECS</span>
              <span>BW {state.bodyWeightKg}KG</span>
            </div>
            <div className="module-body">
              <div className="alert-box">
                <div className="alert-title">30D BASELINE (AVERAGE)</div>
                <div>
                  {HISTORICAL_30D_AVG.kcal} KC | P:{HISTORICAL_30D_AVG.protein}G | C:
                  {HISTORICAL_30D_AVG.carbs}G | F:{HISTORICAL_30D_AVG.fat}G
                </div>
              </div>

              <div className="btn-row">
                {[
                  { lbl: 'CUT (1800)', k: 1800, p: 195, c: 145, f: 45 },
                  { lbl: 'NORMAL (2100)', k: 2100, p: 200, c: 200, f: 47 },
                  { lbl: 'MAINT (2400)', k: 2400, p: 200, c: 260, f: 55 },
                  { lbl: 'AVG (2178)', k: 2178, p: 180, c: 200, f: 56 },
                ].map((pr) => (
                  <button
                    key={pr.lbl}
                    className={`c-btn ${state.targets.kcal === pr.k ? 'active' : 'outline'}`}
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
              <span>{state.manualMode ? 'RATIONS HEUTE' : 'SYNCED RATIONS'} [{mealsToday.length}]</span>
              {!state.manualMode && (
                <button className="c-btn outline" onClick={triggerHealthShortcut}>
                  SYNC
                </button>
              )}
            </div>
            <div className="module-body">
              {state.manualMode && (
                <form
                  onSubmit={addManualMeal}
                  style={{
                    borderBottom: '1px solid var(--line)',
                    paddingBottom: 8,
                    marginBottom: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                  }}
                >
                  <input
                    className="c-input"
                    placeholder="RATION NAME (Z.B. SOJAGRANULAT)"
                    value={manMealLabel}
                    onChange={(e) => setManMealLabel(e.target.value)}
                  />
                  <div className="lcd-grid-4" style={{ border: 'none', gap: 4, marginBottom: 0 }}>
                    <input className="c-input" type="number" placeholder="KCAL" value={manMealKcal} onChange={(e) => setManMealKcal(e.target.value)} />
                    <input className="c-input" type="number" placeholder="P (G)" value={manMealP} onChange={(e) => setManMealP(e.target.value)} />
                    <input className="c-input" type="number" placeholder="C (G)" value={manMealC} onChange={(e) => setManMealC(e.target.value)} />
                    <input className="c-input" type="number" placeholder="F (G)" value={manMealF} onChange={(e) => setManMealF(e.target.value)} />
                  </div>
                  <button type="submit" className="c-btn solid full">
                    + RATION EINTRAGEN
                  </button>
                </form>
              )}
              {mealsToday.length === 0 ? (
                <div className="dim-text">
                  {state.manualMode
                    ? 'KEINE RATIONEN HEUTE EINGETRAGEN.'
                    : 'KEINE DATEN HEUTE. ERNAEHRUNG WIRD AUTOMATISCH UEBER YAZIO / APPLE HEALTH SYNC EINGELESEN.'}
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

          <button
            className="c-btn outline full"
            style={{ marginBottom: 10 }}
            onClick={() => setRationSettingsOpen(true)}
          >
            RATION-EINSTELLUNGEN [LEBENSMITTEL-LISTE] &gt;
          </button>
        </>
      )}

      {/* ================= TAB 3B: RATION-EINSTELLUNGEN (CUSTOM FOOD LISTS) ================= */}
      {tab === 'ration' && !state.hideNutrition && rationSettingsOpen && (
        <section className="module">
          <div className="module-head">
            <span>RATION-EINSTELLUNGEN // QUELLEN</span>
            <button className="c-btn outline" onClick={() => setRationSettingsOpen(false)}>
              &lt; ZURUECK
            </button>
          </div>
          <div className="module-body">
            <div className="dim-text" style={{ marginBottom: 6 }}>
              EIGENE LEBENSMITTEL PRO 100G (WERDEN FUER DEINE RATION-VORSCHLAEGE VERWENDET):
            </div>

            <div className="btn-row">
              {(['protein', 'carbs', 'fat'] as FoodCategory[]).map((cat) => (
                <button
                  key={cat}
                  className={`c-btn ${foodCat === cat ? 'active' : 'outline'}`}
                  onClick={() => setFoodCat(cat)}
                >
                  {cat === 'protein' ? 'PROTEINQUELLE' : cat === 'carbs' ? 'CARB-QUELLE' : 'FETTQUELLE'}
                </button>
              ))}
            </div>

            {/* List for selected category */}
            <div style={{ marginBottom: 10 }}>
              {state.foodSources
                .filter((f) => f.category === foodCat)
                .map((f) => (
                  <div
                    key={f.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '6px 0',
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700 }}>{f.name}</div>
                      <div className="dim-text">
                        PRO 100G: {f.kcalPer100g}KC | P:{f.proteinPer100g}G | C:{f.carbsPer100g}G | F:{f.fatPer100g}G
                      </div>
                    </div>
                    <button
                      className="c-btn"
                      style={{ padding: '1px 6px' }}
                      onClick={() => deleteFoodSource(f.id)}
                    >
                      DEL
                    </button>
                  </div>
                ))}
            </div>

            {/* Add new food form */}
            <form
              onSubmit={addFoodSource}
              style={{
                borderTop: '1px solid var(--line)',
                paddingTop: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div className="dim-text">+ NEUES LEBENSMITTEL ({foodCat.toUpperCase()}) PRO 100G:</div>
              <input
                className="c-input"
                placeholder="NAME (Z.B. TOFU / SUESSKARTOFFEL)"
                value={foodName}
                onChange={(e) => setFoodName(e.target.value)}
              />
              <div className="grid-2">
                <input
                  className="c-input"
                  type="number"
                  step="0.1"
                  placeholder="KCAL / 100G"
                  value={foodKcal}
                  onChange={(e) => setFoodKcal(e.target.value)}
                />
                <input
                  className="c-input"
                  type="number"
                  step="0.1"
                  placeholder="PROTEIN / 100G"
                  value={foodP}
                  onChange={(e) => setFoodP(e.target.value)}
                />
                <input
                  className="c-input"
                  type="number"
                  step="0.1"
                  placeholder="CARBS / 100G"
                  value={foodC}
                  onChange={(e) => setFoodC(e.target.value)}
                />
                <input
                  className="c-input"
                  type="number"
                  step="0.1"
                  placeholder="FETT / 100G"
                  value={foodF}
                  onChange={(e) => setFoodF(e.target.value)}
                />
              </div>
              <button type="submit" className="c-btn solid full">
                LEBENSMITTEL SPEICHERN
              </button>
            </form>
          </div>
        </section>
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

              {state.manualMode && (
                <form onSubmit={addManualSleep} style={{ display: 'flex', gap: 5, marginTop: 8 }}>
                  <input
                    className="c-input"
                    type="number"
                    placeholder="SLEEP SCORE (0-100)"
                    value={manSleepScore}
                    onChange={(e) => setManSleepScore(e.target.value)}
                  />
                  <input
                    className="c-input"
                    type="number"
                    step="0.1"
                    style={{ width: 80 }}
                    placeholder="STD."
                    value={manSleepHours}
                    onChange={(e) => setManSleepHours(e.target.value)}
                  />
                  <button type="submit" className="c-btn solid" style={{ whiteSpace: 'nowrap' }}>
                    LOG
                  </button>
                </form>
              )}
            </div>
          </section>

          {/* 1.5 Weekly Vitamin D (Every 7 Days) */}
          <section className="module">
            <div className="module-head">
              <span>VITAMIN D // 7-TAGE-INTERVALL</span>
              <span>{vitDDue ? 'FAELLIG' : `IN ${vitDDaysLeft}D`}</span>
            </div>
            <div className="module-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <div className="dim-text">STATUS</div>
                  <div className="big-readout" style={{ margin: 0 }}>
                    {vitDDue ? 'JETZT NEHMEN' : `OK // NOCH ${vitDDaysLeft} TAGE`}
                  </div>
                  <div className="dim-text" style={{ marginTop: 2 }}>
                    {lastVitDIso
                      ? `LETZTE: ${new Date(lastVitDIso).toLocaleDateString('de-DE')}`
                      : 'NOCH NICHT GELOGGT'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button className="c-btn solid" onClick={takeVitaminD}>
                    [X] GENOMMEN
                  </button>
                  {state.vitaminDLogs.length > 0 && (
                    <button className="c-btn" onClick={undoVitaminD}>
                      UNDO
                    </button>
                  )}
                </div>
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

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(5, 1fr)',
                  gap: 3,
                  marginBottom: 8,
                }}
              >
                {CAFFEINE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    className="c-btn outline"
                    style={{ padding: '5px 2px', fontSize: '0.72em', textAlign: 'center' }}
                    onClick={() => logCaffeine(p.mg, p.label)}
                  >
                    {p.label} {p.mg}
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

      {/* ================= TAB 5: SETUP (ACCESSED VIA TOP-RIGHT ROTATING GEAR) ================= */}
      {tab === 'setup' && setupGuide && (
        <section className="module">
          <div className="module-head">
            <span>{SETUP_GUIDES[setupGuide].header}</span>
            <button className="c-btn outline" onClick={() => setSetupGuide(null)}>
              X
            </button>
          </div>
          <div className="module-body">
            {(() => {
              const g = SETUP_GUIDES[setupGuide];
              const step = g.steps[guideStep] || g.steps[0];
              return (
                <>
                  <div className="dim-text" style={{ marginBottom: 4 }}>
                    SCHRITT {String(guideStep + 1).padStart(2, '0')} / {String(g.steps.length).padStart(2, '0')}
                  </div>
                  <SegmentedBar value={guideStep + 1} max={g.steps.length} />
                  <div className="big-readout" style={{ marginTop: 10 }}>
                    {step.title}
                  </div>
                  <div style={{ lineHeight: 1.5, marginBottom: 10 }}>{step.body}</div>
                  {step.copyText && (
                    <div style={{ marginBottom: 10 }}>
                      <div className="code-block">{step.copyText}</div>
                      <button
                        className="c-btn outline full"
                        onClick={() => copyGuideText(step.copyText!)}
                      >
                        {step.copyLabel || 'KOPIEREN'}
                      </button>
                    </div>
                  )}
                  <div className="grid-2" style={{ marginTop: 8 }}>
                    <button
                      className="c-btn outline"
                      disabled={guideStep === 0}
                      onClick={() => setGuideStep((s) => Math.max(0, s - 1))}
                    >
                      &lt; ZURUECK
                    </button>
                    {guideStep < g.steps.length - 1 ? (
                      <button
                        className="c-btn solid"
                        onClick={() => setGuideStep((s) => Math.min(g.steps.length - 1, s + 1))}
                      >
                        WEITER &gt;
                      </button>
                    ) : (
                      <button className="c-btn solid" onClick={() => setSetupGuide(null)}>
                        FERTIG
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </section>
      )}

      {tab === 'setup' && !setupGuide && (
        <>
          <section className="module">
            <div className="module-head">
              <span>DISPLAY &amp; FARBEN [CASIO]</span>
              <button className="c-btn outline" onClick={toggleSetup}>
                &lt; ZURUECK
              </button>
            </div>
            <div className="module-body">
              <div className="dim-text" style={{ marginBottom: 4 }}>
                APP-DESIGN MODUS [UMSCHALTBAR]
              </div>
              <div className="grid-2" style={{ marginBottom: 8 }}>
                <button
                  className={`c-btn ${state.uiStyle === 'tactical' ? 'active' : 'outline'}`}
                  onClick={() => {
                    setState((prev) => ({ ...prev, uiStyle: 'tactical' }));
                    flashStatus('DESIGN: TACTICAL OLED');
                  }}
                >
                  TACTICAL OLED
                </button>
                <button
                  className={`c-btn ${state.uiStyle === 'casio-lcd' ? 'active' : 'outline'}`}
                  onClick={() => {
                    setState((prev) => ({ ...prev, uiStyle: 'casio-lcd' }));
                    flashStatus('DESIGN: CASIO LCD 3000 [3D SCHATTEN]');
                  }}
                >
                  CASIO LCD 3000
                </button>
              </div>
              {state.uiStyle === 'casio-lcd' ? (
                <>
                  <div className="alert-box" style={{ marginBottom: 8 }}>
                    <div className="alert-title">3D NEIGUNGS-SCHATTEN [AUTO-KALIBRIERT]</div>
                    <div style={{ marginBottom: 6 }}>
                      KALIBRIERT SICH BEI APP-START &amp; NACH 5 SEK. STARKER NEIGUNG AUTOMATISCH NEU.
                    </div>
                    <button className="c-btn outline full" onClick={recalibrateLcdTilt}>
                      NULLPUNKT JETZT NEU KALIBRIEREN
                    </button>
                  </div>

                  <div className="dim-text" style={{ marginBottom: 4 }}>
                    CASIO LCD VORLAGEN
                  </div>
                  <div className="btn-row">
                    <button
                      className={`c-btn ${state.casioTheme.preset === 'illuminator' ? 'active' : ''}`}
                      onClick={() => setCasioPreset('illuminator')}
                    >
                      ILLUMINATOR
                    </button>
                    <button
                      className={`c-btn ${state.casioTheme.preset === 'classic-olive' ? 'active' : ''}`}
                      onClick={() => setCasioPreset('classic-olive')}
                    >
                      KLASSIK-OLIV
                    </button>
                    <button
                      className={`c-btn ${state.casioTheme.preset === 'retro-amber' ? 'active' : ''}`}
                      onClick={() => setCasioPreset('retro-amber')}
                    >
                      BERNSTEIN
                    </button>
                    <button
                      className={`c-btn ${state.casioTheme.preset === 'ice-blue' ? 'active' : ''}`}
                      onClick={() => setCasioPreset('ice-blue')}
                    >
                      EIS-BLAU
                    </button>
                    <button
                      className={`c-btn ${state.casioTheme.preset === 'night-stealth' ? 'active' : ''}`}
                      onClick={() => setCasioPreset('night-stealth')}
                    >
                      STEALTH
                    </button>
                  </div>

                  <div className="color-row">
                    <span>LCD-FLAECHE</span>
                    <input
                      type="color"
                      className="color-input"
                      value={state.casioTheme.lcdBg}
                      onChange={(e) => updateCasioColor('lcdBg', e.target.value)}
                    />
                  </div>
                  <div className="color-row">
                    <span>LCD-SCHRIFT</span>
                    <input
                      type="color"
                      className="color-input"
                      value={state.casioTheme.ink}
                      onChange={(e) => updateCasioColor('ink', e.target.value)}
                    />
                  </div>
                  <div className="color-row">
                    <span>AKZENT 1 (UHR &amp; NAV)</span>
                    <input
                      type="color"
                      className="color-input"
                      value={state.casioTheme.accent1}
                      onChange={(e) => updateCasioColor('accent1', e.target.value)}
                    />
                  </div>
                  <div className="color-row">
                    <span>AKZENT 2 (RADAR / TAG / NEXT)</span>
                    <input
                      type="color"
                      className="color-input"
                      value={state.casioTheme.accent2}
                      onChange={(e) => updateCasioColor('accent2', e.target.value)}
                    />
                  </div>
                  <div className="color-row">
                    <span>AKZENT 3 (STATS &amp; HAUPTFELD)</span>
                    <input
                      type="color"
                      className="color-input"
                      value={state.casioTheme.accent3}
                      onChange={(e) => updateCasioColor('accent3', e.target.value)}
                    />
                  </div>
                  <div className="color-row">
                    <span>AKZENT 4 (GRAVUR &amp; BALKEN)</span>
                    <input
                      type="color"
                      className="color-input"
                      value={state.casioTheme.accent4}
                      onChange={(e) => updateCasioColor('accent4', e.target.value)}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="dim-text" style={{ marginBottom: 4 }}>
                    OLED-FARBPROFIL
                  </div>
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
                    <button
                      className={`c-btn ${state.theme.preset === 'custom' && state.savedCustomTheme ? 'active' : 'outline'}`}
                      onClick={handleCustomThemeClick}
                    >
                      {state.savedCustomTheme ? 'CUSTOM' : '+CUSTOM'}
                    </button>
                    {state.savedCustomTheme && (
                      <button
                        className="c-btn outline"
                        title="Aktuelle Farben aktiv in Custom speichern"
                        onClick={saveCurrentToCustom}
                      >
                        SAVE
                      </button>
                    )}
                    {state.theme.preset === 'custom' && state.savedCustomTheme && (
                      <button
                        className="c-btn outline"
                        title="Custom Profil zurücksetzen"
                        onClick={resetCustomTheme}
                      >
                        X
                      </button>
                    )}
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
                </>
              )}
              <div className="color-row" style={{ borderBottom: '1px solid var(--line)' }}>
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

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingTop: 8,
                  paddingBottom: 6,
                  borderBottom: '1px solid var(--line)',
                  cursor: 'pointer',
                }}
              >
                <span>ERNAEHRUNG / RATION AUSBLENDEN</span>
                <input
                  type="checkbox"
                  checked={state.hideNutrition}
                  onChange={(e) => {
                    const hide = e.target.checked;
                    setState((prev) => ({ ...prev, hideNutrition: hide }));
                    if (hide) {
                      setRationSettingsOpen(false);
                      setTab((cur) => (cur === 'ration' ? 'ops' : cur));
                    }
                  }}
                />
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingTop: 8,
                  cursor: 'pointer',
                }}
              >
                <span>MANUELLER MODUS (OHNE HEALTH/YAZIO SYNC)</span>
                <input
                  type="checkbox"
                  checked={state.manualMode}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, manualMode: e.target.checked }))
                  }
                />
              </label>
            </div>
          </section>

          {!state.manualMode && (
          <section className="module">
            <div className="module-head">
              <span>TELEMETRY SYNC // YAZIO + HEALTH</span>
              <button className="c-btn outline" onClick={() => openGuide('shortcut')}>
                EINRICHTEN
              </button>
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
                  LOAD DEMO SYNC [WEIGHT + 3D SLEEP SCORE]
                </button>
              </div>

              <div className="dim-text">SYNC-SCHEMA (INCL. GEWICHT &amp; SLEEP SCORE):</div>
              <div className="code-block">
                gymcoach://sync?weight=88.0&amp;kcal=1150&amp;protein=104&amp;carbs=126&amp;fat=23&amp;lastMeal=14:15&amp;steps=8400&amp;sleepScore=84&amp;sleepHours=7.4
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
          )}

          <section className="module">
            <div className="module-head">
              <span>CLOUD SYNC // IPHONE · IPAD · PC</span>
              <button className="c-btn outline" onClick={() => openGuide('cloud')}>
                EINRICHTEN
              </button>
            </div>
            <div className="module-body">
              <div className="dim-text" style={{ marginBottom: 6 }}>
                GERAETEUEBERGREIFENDER SYNC UEBER PRIVATES GITHUB GIST (KOSTENLOS):
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                <input
                  className="c-input"
                  type="password"
                  placeholder="GITHUB TOKEN (GIST SCOPE)"
                  value={state.cloudSync.token}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      cloudSync: { ...prev.cloudSync, token: e.target.value },
                    }))
                  }
                />
                <input
                  className="c-input"
                  placeholder="GIST-ID (LEER LASSEN FUER NEU)"
                  value={state.cloudSync.gistId}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      cloudSync: { ...prev.cloudSync, gistId: e.target.value },
                    }))
                  }
                />
              </div>
              <div className="grid-2" style={{ marginBottom: 6 }}>
                <button className="c-btn solid" onClick={handleCloudPush}>
                  PUSH TO CLOUD
                </button>
                <button className="c-btn outline" onClick={handleCloudPull}>
                  PULL FROM CLOUD
                </button>
              </div>
              <button className="c-btn outline full" onClick={exportFullBackup}>
                VOLLES BACKUP EXPORTIEREN [JSON]
              </button>
            </div>
          </section>

          <section className="module">
            <div className="module-head">
              <span>CASIO WIDGETS</span>
              <button className="c-btn outline" onClick={() => openGuide('widget')}>
                EINRICHTEN
              </button>
            </div>
            <div className="module-body">
              <div className="dim-text" style={{ marginBottom: 6 }}>
                HOMESCREEN &amp; LOCKSCREEN (VIA KOSTENLOSE SCRIPTABLE-APP — 100% SIDESTORE-KOMPATIBEL):
              </div>
              <div className="grid-2" style={{ marginBottom: 8 }}>
                <div className="ex-block" style={{ marginBottom: 0 }}>
                  <div className="dim-text">MODUS: STREAKS</div>
                  <div style={{ fontWeight: 700, marginTop: 2 }}>PROTO-X {disciplineStreak.days}D</div>
                  <div style={{ fontWeight: 700 }}>ETHANOL {alcoholStreak.days}D</div>
                  <div className="dim-text">STIM {trackData.todayTotalMg}MG</div>
                </div>
                <div className="ex-block" style={{ marginBottom: 0 }}>
                  <div className="dim-text">MODUS: OPS</div>
                  <div style={{ fontWeight: 700, marginTop: 2 }}>{activeWorkout.shortTitle}</div>
                  <div>GYM {state.isRestDay ? 'OFF' : formatHHMM(currentGymMins)}</div>
                  <div className="dim-text">SLP-3D {trackData.sleepScoreAvg3d ?? '--'}</div>
                </div>
              </div>
              <button className="c-btn outline full" onClick={exportWidgetSnapshot}>
                WIDGET-SNAPSHOT EXPORTIEREN [JSON]
              </button>
            </div>
          </section>
        </>
      )}

      </div>
      </div>
      {/* Casio Bottom Function Keys — SETUP moved to top-right rotating gear */}
      <nav className="watch-nav">
        <div
          className="watch-nav-inner"
          style={{ gridTemplateColumns: state.hideNutrition ? 'repeat(3, 1fr)' : 'repeat(4, 1fr)' }}
        >
          <button className={`nav-key ${tab === 'ops' ? 'active' : ''}`} onClick={() => setTab('ops')}>
            OPS
          </button>
          <button
            className={`nav-key ${tab === 'train' ? 'active' : ''}`}
            onClick={() => setTab('train')}
          >
            TRAIN
          </button>
          {!state.hideNutrition && (
            <button
              className={`nav-key ${tab === 'ration' ? 'active' : ''}`}
              onClick={() => setTab('ration')}
            >
              RATION
            </button>
          )}
          <button
            className={`nav-key ${tab === 'track' ? 'active' : ''}`}
            onClick={() => setTab('track')}
          >
            TRACK
          </button>
        </div>
        {state.uiStyle === 'casio-lcd' && (
          <div className="casio-bezel-footer" aria-hidden="true">
            <span className="casio-bf-gold">— FIELD TIME —</span>
            <span className="casio-bf-white">WATER RESIST</span>
          </div>
        )}
      </nav>
    </div>
  );
}
