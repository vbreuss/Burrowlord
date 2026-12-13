import './style.css';
import { Music } from './audio/music';
import { isLanguage, setLanguage, type Language } from './i18n';
import { GameRenderer } from './render/renderer';
import { Game } from './sim/game';
import { GOALS_DONE_KEY, Hud } from './ui/hud';
import { Input } from './ui/input';

const STEP = 1 / 30;
const root = document.getElementById('app')!;
const randomSeed = () => 100000 + Math.floor(Math.random() * 900000);
/** `?debug` on the dev server starts every map rich, to try out buildings and upgrades; never in a real build, where it would spoil shared scores. */
const debug = import.meta.env.DEV && new URLSearchParams(location.search).has('debug');
const DEBUG_RESOURCES = { gold: 99999, stone: 99999, iron: 99999, fungus: 99999, souls: 99999, crystal: 99999 };
const LANGUAGE_KEY = 'burrowlord.language';

function applyLanguage(lang: Language): void {
  setLanguage(lang);
  document.documentElement.lang = lang;
}

const storedLanguage = localStorage.getItem(LANGUAGE_KEY);
if (isLanguage(storedLanguage)) applyLanguage(storedLanguage);

/** Puts the seed into the address bar, so the URL is always a link to the map being played. */
function createGame(seed: number): Game {
  const url = new URL(location.href);
  url.searchParams.set('seed', String(seed));
  history.replaceState(null, '', url);
  return Game.create(seed, { objectives: localStorage.getItem(GOALS_DONE_KEY) !== '1', resources: debug ? DEBUG_RESOURCES : undefined });
}

const linked = Number(new URLSearchParams(location.search).get('seed'));
let game = createGame(Number.isInteger(linked) && linked > 0 ? linked : randomSeed());
let paused = false;
const togglePause = () => (paused = !paused);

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
  if ((e.target as Element).closest('#dock button, #menu button')) music.sounds()?.click();
});
let lastStatus = game.status;
const input = new Input(renderer, () => game, togglePause);
const hudActions = {
  newGame: (seed = randomSeed()) => {
    game = createGame(seed);
    renderer.setGame(game);
    input.newGame();
    paused = false;
  },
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
};
let hud = new Hud(root, input, renderer, () => game, hudActions);

if (import.meta.env.DEV) Object.assign(window, { burrowlord: { game: () => game, input, renderer } });

let last = performance.now();
let acc = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!paused && !input.menuOpen) {
    acc += dt;
    while (acc >= STEP) {
      game.step(STEP);
      acc -= STEP;
    }
  }
  for (const e of game.effects.splice(0)) {
    renderer.effect(e);
    music.effect(e, game.grid);
    hud.effect(e);
  }
  if (game.status !== lastStatus && game.status !== 'playing') music.sounds()?.sting(game.status === 'won');
  lastStatus = game.status;
  music.setTension(game.heroes().some((h) => h.stance === 'aggressive'));
  input.update(dt);
  renderer.render(dt, input.hover, input.selection, input.selectedBuilding);
  hud.update(game, paused, music.settings);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
