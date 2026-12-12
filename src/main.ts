import './style.css';
import { Music } from './audio/music';
import { GameRenderer } from './render/renderer';
import { Game } from './sim/game';
import { Hud } from './ui/hud';
import { Input } from './ui/input';

const STEP = 1 / 30;
const root = document.getElementById('app')!;
const newSeed = () => Math.floor(Math.random() * 1e9);

let game = Game.create(newSeed());
let paused = false;
const togglePause = () => (paused = !paused);

const music = new Music();
const startMusic = () => music.start();
window.addEventListener('pointerdown', startMusic, { once: true });
window.addEventListener('keydown', startMusic, { once: true });
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') music.toggleMute();
});

const renderer = new GameRenderer(root);
renderer.setGame(game);
const input = new Input(renderer, () => game, togglePause);
const hud = new Hud(root, input, renderer, () => game, {
  restart: () => {
    game = Game.create(newSeed());
    renderer.setGame(game);
    input.reset();
    paused = false;
  },
  toggleMusic: () => {
    music.start();
    music.toggleMute();
  },
});

if (import.meta.env.DEV) Object.assign(window, { burrowlord: { game: () => game, input, renderer } });

let last = performance.now();
let acc = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!paused) {
    acc += dt;
    while (acc >= STEP) {
      game.step(STEP);
      acc -= STEP;
    }
  }
  for (const e of game.effects.splice(0)) {
    renderer.effect(e);
    music.effect(e);
  }
  music.setTension(game.heroes().some((h) => h.stance === 'aggressive'));
  input.update(dt);
  renderer.render(dt, input.hover, input.selection, input.selectedBuilding);
  hud.update(game, paused, !music.muted);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
