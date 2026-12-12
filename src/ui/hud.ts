import { CONFIG, ROOM_COST, ROOM_NAME, UNIT_STATS, unitName } from '../sim/config';
import type { Game } from '../sim/game';
import { Room, Tile } from '../sim/types';
import type { Input } from './input';
import { TOOL_ROOM, TOOLS, type Tool } from './tools';

const TOOL_LABEL: Record<Tool, string> = {
  dig: 'Dig',
  treasury: 'Treasury',
  lair: 'Lair',
  hatchery: 'Hatchery',
  training: 'Training',
  sell: 'Sell',
  command: 'Command',
  banner: 'Banner',
};

const TILE_NAME: Record<Tile, string> = {
  [Tile.Bedrock]: 'Impenetrable bedrock',
  [Tile.Rock]: 'Earth',
  [Tile.Gold]: `Gold seam (${CONFIG.goldPerTile} gold)`,
  [Tile.Floor]: 'Unclaimed floor',
  [Tile.Claimed]: 'Claimed floor',
  [Tile.Heart]: 'Dungeon Heart',
  [Tile.Portal]: 'Portal',
  [Tile.HeroGate]: 'Hero Gate',
};

function formatTime(s: number): string {
  const t = Math.ceil(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly toolButtons = new Map<Tool, HTMLButtonElement>();
  private summonButton!: HTMLButtonElement;
  private musicButton!: HTMLButtonElement;

  constructor(
    root: HTMLElement,
    private readonly input: Input,
    private readonly actions: { summon: () => void; restart: () => void; toggleMusic: () => void },
  ) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div id="topbar">
        <span class="stat">⛁ <b data-el="gold"></b></span>
        <span class="stat">⛏ Diglings <b data-el="diglings"></b></span>
        <span class="stat">☠ Creatures <b data-el="creatures"></b></span>
        <span class="stat">♥ Heart <b data-el="heart"></b></span>
        <span class="stat">⚔ <b data-el="wave"></b></span>
        <span class="stat dim" data-el="clock"></span>
      </div>
      <div id="toolbar"></div>
      <div id="hand" data-el="hand"></div>
      <div id="selection" data-el="selection">
        <span data-el="selCount"></span>
        <button data-el="selAggressive"><span class="key">F</span>Aggressive</button>
        <button data-el="selGuard"><span class="key">G</span>Guard here</button>
        <button data-el="selRetreat"><span class="key">R</span><span data-el="selRetreatLabel"></span></button>
      </div>
      <div id="log" data-el="log"></div>
      <div id="info" data-el="info"></div>
      <div id="help">
        <b>Burrowlord</b><br>
        Left-drag: use tool · 1–8: pick tool · Esc: cancel<br>
        Left-click unit: pick up · Right-click: drop / slap<br>
        Command (7): select creatures, right-click to move / attack<br>
        WASD / arrows / screen edge / middle-drag: pan · Wheel: zoom<br>
        Space: pause · M: music
      </div>
      <div id="overlay" data-el="overlay"><div><h1 data-el="overlayTitle"></h1><p data-el="overlayText"></p><button data-el="restart">Play again</button></div></div>
      <div id="paused" data-el="paused">PAUSED</div>`,
    );
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((e) => (this.el[e.dataset.el!] = e));

    const toolbar = root.querySelector('#toolbar')!;
    TOOLS.forEach((tool, k) => {
      const room = TOOL_ROOM[tool];
      const button = document.createElement('button');
      const cost = room !== undefined ? ROOM_COST[room] : tool === 'banner' ? CONFIG.bannerCost : null;
      button.innerHTML = `<span class="key">${k + 1}</span>${TOOL_LABEL[tool]}${cost !== null ? `<small>${cost}</small>` : ''}`;
      button.addEventListener('click', () => (this.input.tool = tool));
      toolbar.appendChild(button);
      this.toolButtons.set(tool, button);
    });
    this.summonButton = document.createElement('button');
    this.summonButton.className = 'summon';
    this.summonButton.addEventListener('click', () => this.actions.summon());
    toolbar.appendChild(this.summonButton);
    this.musicButton = document.createElement('button');
    this.musicButton.className = 'music';
    this.musicButton.addEventListener('click', () => this.actions.toggleMusic());
    toolbar.appendChild(this.musicButton);
    this.el.restart.addEventListener('click', () => this.actions.restart());
    this.el.selAggressive.addEventListener('click', () => this.input.setStance('aggressive'));
    this.el.selGuard.addEventListener('click', () => this.input.setStance('guard'));
    this.el.selRetreat.addEventListener('click', () => this.input.toggleRetreat());
  }

  update(game: Game, paused: boolean, musicOn: boolean): void {
    this.musicButton.innerHTML = `<span class="key">M</span>Music<small>${musicOn ? 'on' : 'off'}</small>`;
    this.el.gold.textContent = `${game.gold} / ${game.storageCapacity()}`;
    this.el.diglings.textContent = String(game.diglingCount());
    this.el.creatures.textContent = `${game.creatures(true).length} / ${Math.min(CONFIG.maxCreatures, game.countRoom(Room.Lair))}`;
    this.el.heart.textContent = `${Math.ceil(game.heartHp)}`;
    const next = game.nextWaveIn();
    this.el.wave.textContent =
      next === null
        ? `Final wave! ${game.heroes().length} heroes left`
        : `Wave ${game.waveIndex + 1}/${game.waves.length} in ${formatTime(next)}`;
    this.el.clock.textContent = formatTime(game.time);

    for (const [tool, button] of this.toolButtons) button.classList.toggle('active', tool === this.input.tool);
    const cost = game.diglingCost();
    this.summonButton.innerHTML = `Summon Digling<small>${cost}</small>`;
    this.summonButton.disabled = game.gold < cost || game.diglingCount() >= CONFIG.maxDiglings;

    const selected = game.commandable([...this.input.selection]);
    this.el.selection.style.display = selected.length ? 'flex' : 'none';
    if (selected.length) {
      const guarding = selected.filter((u) => u.stance === 'guard').length;
      this.el.selCount.textContent = `${selected.length} selected${guarding ? ` (${guarding} guarding)` : ''}`;
      this.el.selRetreatLabel.textContent = `Retreat when hurt: ${selected.every((u) => u.retreat) ? 'on' : selected.some((u) => u.retreat) ? 'some' : 'off'}`;
    }
    this.el.hand.textContent = game.hand.length ? `Hand: ${game.hand.map(unitName).join(', ')}` : '';
    this.el.hand.style.display = game.hand.length ? 'block' : 'none';
    this.el.log.innerHTML = game.messages
      .slice(-6)
      .map((m) => `<div>${m.text}</div>`)
      .join('');
    this.el.info.innerHTML = this.describeHover(game);
    this.el.paused.style.display = paused && game.status === 'playing' ? 'block' : 'none';

    this.el.overlay.style.display = game.status === 'playing' ? 'none' : 'flex';
    if (game.status !== 'playing') {
      this.el.overlayTitle.textContent = game.status === 'won' ? 'Victory!' : 'Defeat';
      this.el.overlayText.textContent =
        game.status === 'won'
          ? `You crushed every hero wave in ${formatTime(game.time)}.`
          : 'The heroes destroyed your Dungeon Heart.';
    }
  }

  private describeHover(game: Game): string {
    const { unit, tile } = this.input.hover;
    if (unit) {
      const name = unitName(unit);
      const hp = `HP ${Math.ceil(unit.hp)}/${unit.maxHp}`;
      if (unit.faction === 'hero') return `<b>${name}</b> (hero) · ${hp}`;
      if (unit.kind === 'digling') return `<b>${name}</b> · ${hp} · ${unit.activity}${unit.carrying ? ` · carrying ${unit.carrying} gold` : ''}`;
      return (
        `<b>${name}</b> Lv ${unit.level} · ${hp} · ${unit.activity} · ${unit.stance}${unit.retreat ? ' · retreats when hurt' : ''}<br>` +
        `Happiness ${Math.round(unit.happiness)} · Hunger ${Math.round(unit.hunger)} · Energy ${Math.round(unit.energy)}` +
        ` · Wage ${UNIT_STATS[unit.kind].wage * unit.level}${unit.bed < 0 ? ' · <span class="warn">no bed!</span>' : ''}`
      );
    }
    if (tile < 0) return '';
    if (!game.revealed[tile]) return 'Unexplored';
    const g = game.grid;
    const t = g.tiles[tile] as Tile;
    const room = g.rooms[tile] as Room;
    let text = room !== Room.None ? ROOM_NAME[room] : TILE_NAME[t];
    if (g.marked[tile]) text += ' (marked for digging)';
    if (t === Tile.Heart) text += ` · HP ${Math.ceil(game.heartHp)}/${CONFIG.heartHp}`;
    if (t === Tile.Portal) text += game.isPortalActive() ? ' (claimed)' : ' (claim a tile next to it)';
    return text;
  }
}
