import './style.css';
import { threatIntensity } from './audio/composer';
import { Music } from './audio/music';
import { PerfOverlay, stressScenario } from './debug-perf';
import { isLanguage, setLanguage, type Language } from './i18n';
import { fixedSteps, nextSpeed, STEP } from './loop';
import { GameRenderer } from './render/renderer';
import { clearSave, deleteNamedSave, listSaves, loadNamedSave, loadSave, peekSave, snapshot, writeNamedSave, writeSave, type Snapshot } from './save-slot';
import { Game } from './sim/game';
import { DIFFICULTIES, type Difficulty } from './sim/types';
import { GOALS_DONE_KEY, Hud } from './ui/hud';
import { Input } from './ui/input';
import { loadKeyboardLayout } from './ui/keys';
import { initialScale, nextScale, UI_SCALE_KEY } from './ui/scale';

const root = document.getElementById('app')!;
const randomSeed = () => 100000 + Math.floor(Math.random() * 900000);
/** `?debug` on the dev server starts every map rich, to try out buildings and upgrades; never in a real build, where it would spoil shared scores. */
const debug = import.meta.env.DEV && new URLSearchParams(location.search).has('debug');
/** `?debug&stress` fills the map around the Core with towers and heroes on a fixed seed, to measure rendering. */
const stress = debug && new URLSearchParams(location.search).has('stress');
const STRESS_SEED = 424242;
const DEBUG_RESOURCES = { gold: 99999, stone: 99999, iron: 99999, fungus: 99999, souls: 99999, crystal: 99999 };
const LANGUAGE_KEY = 'burrowlord.language';
/** The difficulty last picked for a new run; Easy until the player picks one. */
const DIFFICULTY_KEY = 'burrowlord.difficulty';
const isDifficulty = (v: unknown): v is Difficulty => DIFFICULTIES.includes(v as Difficulty);

function applyLanguage(lang: Language): void {
  setLanguage(lang);
  document.documentElement.lang = lang;
}

const storedLanguage = localStorage.getItem(LANGUAGE_KEY);
if (isLanguage(storedLanguage)) applyLanguage(storedLanguage);

let uiScale = initialScale(localStorage.getItem(UI_SCALE_KEY), matchMedia('(pointer: coarse)').matches);
const applyUiScale = () => document.documentElement.style.setProperty('--ui-scale', String(uiScale));
applyUiScale();
// A long-press on a touch screen raises the context menu anywhere in the game, not only on the map.
document.addEventListener('contextmenu', (e) => e.preventDefault());

/** Puts the seed and difficulty into the address bar, so the URL is always a link to the run being played. */
function showRun(game: Game): void {
  const url = new URL(location.href);
  url.searchParams.set('seed', String(game.seed));
  url.searchParams.set('difficulty', game.level());
  history.replaceState(null, '', url);
}

function createGame(seed: number, difficulty: Difficulty): Game {
  const game = Game.create(seed, { difficulty, objectives: localStorage.getItem(GOALS_DONE_KEY) !== '1', resources: debug ? DEBUG_RESOURCES : undefined });
  showRun(game);
  return game;
}

const params = new URLSearchParams(location.search);
const linked = Number(params.get('seed'));
const storedDifficulty = localStorage.getItem(DIFFICULTY_KEY);
let difficulty: Difficulty = isDifficulty(params.get('difficulty')) ? (params.get('difficulty') as Difficulty) : isDifficulty(storedDifficulty) ? storedDifficulty : 'easy';
let game = createGame(stress ? STRESS_SEED : Number.isInteger(linked) && linked > 0 ? linked : randomSeed(), difficulty);
if (stress) stressScenario(game);
let paused = false;
/** Seconds of game time between autosaves, on top of the one at every wave launch. */
const AUTOSAVE_EVERY = 60;
/** The run the intro card offers to continue; gone once a run has been continued or a new one has started. */
let savedRun = peekSave(localStorage);
let lastSave = { time: 0, wave: 0 };
/** The run as its latest wave was sent, which is what a named save stores; null until the first wave is sent. */
let waveStart: Snapshot | null = null;
/** Called before and after every step, so the snapshot is taken before the first hero of a new wave comes out. */
function trackWaveStart(): void {
  const sent = game.waves?.sent ?? 0;
  if (sent > 0 && waveStart?.wave !== sent) waveStart = snapshot(game);
}
/** A game still waiting behind the intro card is never saved, so it cannot overwrite the run the card offers to continue. */
function autosave(): void {
  if (stress || game.status !== 'playing' || game.time === 0) return;
  writeSave(localStorage, game, waveStart);
  savedRun = null;
  lastSave = { time: game.time, wave: game.waves?.sent ?? 0 };
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') autosave();
});
window.addEventListener('pagehide', autosave);
const togglePause = () => (paused = !paused);
/** Game speed from SPEEDS; pausing leaves it as it is. */
let speed = 1;
/** Picking a speed means the player wants the game running. */
const setSpeed = (n: number) => {
  speed = n;
  paused = false;
};

const renderer = new GameRenderer(root);
renderer.setGame(game);

const music = new Music((x, y) => renderer.hearing(x, y));
const startMusic = () => music.start();
window.addEventListener('pointerdown', startMusic, { once: true });
window.addEventListener('keydown', startMusic, { once: true });
renderer.onDigStrike = (x, y) => music.sounds()?.dig(x, y);
root.addEventListener('click', (e) => {
  if ((e.target as Element).closest('#hub .well, #hub button, #status button, #intro button')) music.sounds()?.click();
});
let lastStatus = game.status;
const input = new Input(renderer, () => game, togglePause, () => setSpeed(nextSpeed(speed)));
if (stress) input.introOpen = false;
const hudActions = {
  newGame: (seed = randomSeed(), level = difficulty) => {
    clearSave(localStorage);
    savedRun = null;
    lastSave = { time: 0, wave: 0 };
    waveStart = null;
    game = createGame(seed, level);
    renderer.setGame(game);
    input.newGame();
    input.introOpen = true;
    paused = false;
  },
  /** Picks the difficulty of new runs; the run waiting behind the start screen, untouched and never saved, is made afresh on the same map. */
  setDifficulty: (level: Difficulty) => {
    difficulty = level;
    localStorage.setItem(DIFFICULTY_KEY, level);
    if (!input.introOpen || game.time > 0) return;
    game = createGame(game.seed, level);
    renderer.setGame(game);
  },
  /** Guided runs are those that start with the goals; finishing the goals turns later runs free, and the start screen can turn them back on. */
  setGuided: (guided: boolean) => {
    if (guided) localStorage.removeItem(GOALS_DONE_KEY);
    else localStorage.setItem(GOALS_DONE_KEY, '1');
    if (!input.introOpen || game.time > 0) return;
    game = createGame(game.seed, difficulty);
    renderer.setGame(game);
  },
  togglePause,
  setSpeed,
  toggleMusic: () => {
    music.start();
    music.toggleMusic();
  },
  toggleSfx: () => {
    music.start();
    music.toggleSfx();
  },
  setVolume: (bus: 'music' | 'sfx', volume: number) => music.setVolume(bus, volume),
  setLanguage: (lang: Language) => {
    applyLanguage(lang);
    localStorage.setItem(LANGUAGE_KEY, lang);
    hud.dispose();
    hud = new Hud(root, input, renderer, () => game, hudActions);
  },
  cycleUiScale: () => {
    uiScale = nextScale(uiScale);
    localStorage.setItem(UI_SCALE_KEY, String(uiScale));
    applyUiScale();
  },
  savedRun: () => savedRun,
  continueRun: () => {
    savedRun = null;
    const restored = loadSave(localStorage);
    if (restored) playRestored(restored.game, restored.waveStart);
  },
  /** The wave and game time a named save made now would go back to: the latest wave's start, or now before the first wave. */
  savePoint: () => ({ seed: game.seed, ...(waveStart ? { wave: waveStart.wave, time: waveStart.time } : { wave: game.waves?.sent ?? 0, time: game.time }) }),
  saveGame: (name: string) => writeNamedSave(localStorage, name, waveStart ?? snapshot(game), Date.now()),
  listSaves: () => listSaves(localStorage),
  loadGame: (name: string) => {
    const restored = loadNamedSave(localStorage, name);
    if (restored) playRestored(restored, null);
  },
  deleteSave: (name: string) => deleteNamedSave(localStorage, name),
};
/** Swaps in a restored game, paused so the player can look around before it runs on. */
function playRestored(restored: Game, start: Snapshot | null): void {
  game = restored;
  waveStart = start;
  trackWaveStart();
  showRun(game);
  renderer.setGame(game);
  input.newGame();
  input.introOpen = false;
  input.menuOpen = false;
  paused = true;
  lastStatus = game.status;
  lastSave = { time: game.time, wave: game.waves?.sent ?? 0 };
}
let hud = new Hud(root, input, renderer, () => game, hudActions);
void loadKeyboardLayout();

const perf = debug ? new PerfOverlay(root, renderer.info) : null;
if (import.meta.env.DEV) Object.assign(window, { burrowlord: { game: () => game, input, renderer, perf } });

let last = performance.now();
let acc = 0;
function frame(now: number): void {
  const started = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const running = !paused && !input.menuOpen && !input.introOpen && !input.codexOpen && !input.treeOpen;
  trackWaveStart();
  if (running) {
    const run = fixedSteps(acc, dt, speed);
    acc = run.acc;
    for (let k = 0; k < run.steps; k++) {
      game.step(STEP);
      trackWaveStart();
    }
  }
  for (const e of game.effects.splice(0)) {
    renderer.effect(e);
    music.effect(e, game.grid);
    hud.effect(e);
  }
  if (game.status !== lastStatus && game.status !== 'playing') {
    music.sounds()?.sting();
    clearSave(localStorage);
  }
  if (game.status === 'playing' && ((game.waves?.sent ?? 0) !== lastSave.wave || game.time - lastSave.time >= AUTOSAVE_EVERY)) autosave();
  lastStatus = game.status;
  music.setChampions(game.heroes().flatMap((h) => (h.champion ? [h.champion] : [])));
  music.setThreat(threatIntensity(game.heroes().filter((h) => h.stance === 'aggressive').map((h) => game.distanceTo(h, game.heart))));
  input.update(dt);
  renderer.render(running ? dt : 0, input.hover, input.selection, input.selectedBuilding);
  hud.update(game, paused, speed, music.settings);
  perf?.frame(now, performance.now() - started);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
