import './style.css';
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

const renderer = new GameRenderer(root);
renderer.setGame(game);
const input = new Input(renderer, () => game, togglePause);
const hud = new Hud(root, input, {
  summon: () => game.summonDigling(),
  restart: () => {
    game = Game.create(newSeed());
    renderer.setGame(game);
    paused = false;
  },
});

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
  input.update(dt);
  renderer.render(dt, input.hover);
  hud.update(game, paused);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
