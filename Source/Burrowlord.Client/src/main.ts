import './style.css';
import { threatIntensity } from './audio/composer';
import { Music } from './audio/music';
import { PerfOverlay, stressScenario } from './debug-perf';
import { isLanguage, setLanguage, type Language } from './i18n';
import { fixedSteps, nextSpeed, STEP } from './loop';
import { GameRenderer } from './render/renderer';
import { clearSave, loadSave, peekSave, writeSave } from './save-slot';
import { Game } from './sim/game';
import { GOALS_DONE_KEY, HUB_SEEN_KEY, Hud } from './ui/hud';
import { Input } from './ui/input';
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

/** Puts the seed into the address bar, so the URL is always a link to the map being played. */
function showSeed(seed: number): void {
  const url = new URL(location.href);
  url.searchParams.set('seed', String(seed));
  history.replaceState(null, '', url);
}

function createGame(seed: number): Game {
  showSeed(seed);
  return Game.create(seed, { objectives: localStorage.getItem(GOALS_DONE_KEY) !== '1', resources: debug ? DEBUG_RESOURCES : undefined });
}

const linked = Number(new URLSearchParams(location.search).get('seed'));
let game = createGame(stress ? STRESS_SEED : Number.isInteger(linked) && linked > 0 ? linked : randomSeed());
if (stress) stressScenario(game);
let paused = false;
/** Seconds of game time between autosaves, on top of the one at every wave launch. */
const AUTOSAVE_EVERY = 60;
/** The run the intro card offers to continue; gone once a run has been continued or a new one has started. */
let savedRun = peekSave(localStorage, __BUILD_ID__);
let lastSave = { time: 0, wave: 0 };
/** A game still waiting behind the intro card is never saved, so it cannot overwrite the run the card offers to continue. */
function autosave(): void {
  if (stress || game.status !== 'playing' || game.time === 0) return;
  writeSave(localStorage, game, __BUILD_ID__);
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
window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyM' || e.repeat) return;
  if (e.shiftKey) music.toggleSfx();
  else music.toggleMusic();
});
renderer.onDigStrike = (x, y) => music.sounds()?.dig(x, y);
root.addEventListener('click', (e) => {
  if ((e.target as Element).closest('#hub .well, #hub button, #status button, #intro button')) music.sounds()?.click();
});
let lastStatus = game.status;
const input = new Input(renderer, () => game, togglePause, () => setSpeed(nextSpeed(speed)));
if (!localStorage.getItem(HUB_SEEN_KEY)) input.side = 'goals';
if (stress) input.introOpen = false;
const hudActions = {
  newGame: (seed = randomSeed()) => {
    clearSave(localStorage);
    savedRun = null;
    lastSave = { time: 0, wave: 0 };
    game = createGame(seed);
    renderer.setGame(game);
    input.newGame();
    input.introOpen = true;
    paused = false;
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
    const restored = loadSave(localStorage, __BUILD_ID__);
    savedRun = null;
    if (!restored) return;
    game = restored;
    showSeed(game.seed);
    renderer.setGame(game);
    input.newGame();
    input.introOpen = false;
    paused = true;
    lastStatus = game.status;
    lastSave = { time: game.time, wave: game.waves?.sent ?? 0 };
  },
};
let hud = new Hud(root, input, renderer, () => game, hudActions);

const perf = debug ? new PerfOverlay(root, renderer.info) : null;
if (import.meta.env.DEV) Object.assign(window, { burrowlord: { game: () => game, input, renderer, perf } });

let last = performance.now();
let acc = 0;
function frame(now: number): void {
  const started = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const running = !paused && !input.menuOpen && !input.introOpen;
  if (running) {
    const run = fixedSteps(acc, dt, speed);
    acc = run.acc;
    for (let k = 0; k < run.steps; k++) game.step(STEP);
  }
  for (const e of game.effects.splice(0)) {
    renderer.effect(e);
    music.effect(e, game.grid);
    hud.effect(e);
  }
  if (game.status !== lastStatus && game.status !== 'playing') {
    music.sounds()?.sting(game.status === 'won');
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
