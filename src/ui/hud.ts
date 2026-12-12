import { BUILDINGS, CONFIG, ERA_NAMES, KEEPER_BUILDINGS, RESOURCE_NAMES, TECHS, UNIT_ERA, UNIT_STATS, unitName } from '../sim/config';
import type { Game } from '../sim/game';
import { RESOURCES, Tile, type Building, type BuildingKind, type Cost, type TechId, type UnitKind } from '../sim/types';
import type { Input } from './input';
import { TOOLS, type Tool } from './tools';

const TOOL_LABEL: Record<Tool, string> = { dig: 'Dig', command: 'Command', banner: 'Banner', demolish: 'Demolish' };

const TILE_NAME: Record<Tile, string> = {
  [Tile.Bedrock]: 'Impenetrable bedrock',
  [Tile.Rock]: `Earth (${CONFIG.digYield.rock} stone)`,
  [Tile.Gold]: `Gold seam (${CONFIG.digYield.gold} gold)`,
  [Tile.Iron]: `Iron vein (${CONFIG.digYield.iron} iron)`,
  [Tile.Floor]: 'Unclaimed floor',
  [Tile.Claimed]: 'Claimed floor',
};

function formatTime(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

function formatCost(cost: Cost): string {
  return RESOURCES.filter((r) => cost[r])
    .map((r) => `<span class="res res-${r}"></span>${cost[r]}`)
    .join(' ');
}

/** Rewriting unchanged markup every frame would replace the element under the pointer and swallow clicks. */
function setHtml(el: HTMLElement, html: string): void {
  if (el.dataset.html !== html) {
    el.dataset.html = html;
    el.innerHTML = html;
  }
}

export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly toolButtons = new Map<Tool, HTMLButtonElement>();
  private readonly buildButtons = new Map<BuildingKind, HTMLButtonElement>();
  private readonly trainButtons = new Map<UnitKind, HTMLButtonElement>();
  private readonly techButtons = new Map<TechId, HTMLButtonElement>();
  private musicButton!: HTMLButtonElement;
  private game!: Game;
  private panelFor = -1;
  private queueKey = '';

  constructor(
    root: HTMLElement,
    private readonly input: Input,
    private readonly actions: { restart: () => void; toggleMusic: () => void },
  ) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div id="topbar">
        ${RESOURCES.map((r) => `<span class="stat" title="${RESOURCE_NAMES[r]}"><span class="res res-${r}"></span><b data-el="res-${r}"></b></span>`).join('')}
        <span class="stat" title="Population">☗ <b data-el="pop"></b></span>
        <span class="stat">Era: <b data-el="era"></b></span>
        <span class="stat" data-el="raid"></span>
        <span class="stat dim" data-el="clock"></span>
      </div>
      <div id="panel" data-el="panel"></div>
      <div id="bottom">
        <div id="hand" data-el="hand"></div>
        <div id="selection" data-el="selection">
          <span data-el="selCount"></span>
          <button data-el="selAggressive"><span class="key">F</span>Aggressive</button>
          <button data-el="selGuard"><span class="key">G</span>Guard here</button>
          <button data-el="selRetreat"><span class="key">R</span><span data-el="selRetreatLabel"></span></button>
        </div>
        <div id="feed">
          <div id="log" data-el="log"></div>
          <div id="info" data-el="info"></div>
        </div>
        <div id="buildbar" data-el="buildbar"></div>
        <div id="toolbar"></div>
      </div>
      <div id="help">
        <b>Burrowlord</b><br>
        Left-drag: dig marks · 1–4: tools · Esc: cancel<br>
        Click a building: train &amp; research · Right-click: rally point<br>
        Command (2): select creatures, right-click to move / attack<br>
        Left-click creature: pick up · Right-click: drop / slap<br>
        WASD / edge / middle-drag: pan · Wheel: zoom · Space: pause · M: music
      </div>
      <div id="overlay" data-el="overlay"><div><h1 data-el="overlayTitle"></h1><p data-el="overlayText"></p><button data-el="restart">Play again</button></div></div>
      <div id="paused" data-el="paused">PAUSED</div>`,
    );
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((e) => (this.el[e.dataset.el!] = e));

    const toolbar = root.querySelector('#toolbar')!;
    TOOLS.forEach((tool, k) => {
      const button = document.createElement('button');
      const cost = tool === 'banner' ? `<small>${formatCost(CONFIG.bannerCost)}</small>` : '';
      button.innerHTML = `<span class="key">${k + 1}</span>${TOOL_LABEL[tool]}${cost}`;
      button.addEventListener('click', () => this.input.setTool(tool));
      toolbar.appendChild(button);
      this.toolButtons.set(tool, button);
    });
    this.musicButton = document.createElement('button');
    this.musicButton.className = 'music';
    this.musicButton.addEventListener('click', () => this.actions.toggleMusic());
    toolbar.appendChild(this.musicButton);

    for (const kind of KEEPER_BUILDINGS) {
      const button = document.createElement('button');
      button.addEventListener('click', () => this.input.startPlacing(kind));
      this.el.buildbar.appendChild(button);
      this.buildButtons.set(kind, button);
    }

    this.el.panel.addEventListener('click', (e) => this.onPanelClick(e));
    this.el.restart.addEventListener('click', () => this.actions.restart());
    this.el.selAggressive.addEventListener('click', () => this.input.setStance('aggressive'));
    this.el.selGuard.addEventListener('click', () => this.input.setStance('guard'));
    this.el.selRetreat.addEventListener('click', () => this.input.toggleRetreat());
  }

  update(game: Game, paused: boolean, musicOn: boolean): void {
    if (this.game !== game) this.panelFor = -1;
    this.game = game;
    setHtml(this.musicButton, `<span class="key">M</span>Music<small>${musicOn ? 'on' : 'off'}</small>`);
    for (const r of RESOURCES) this.el[`res-${r}`].textContent = String(Math.floor(game.resources[r]));
    this.el.pop.textContent = `${game.popUsed()} / ${game.popCap()}`;
    this.el.era.textContent = ERA_NAMES[game.era()];
    const raiding = game.heroes().some((h) => h.stance === 'aggressive');
    const c = game.commander;
    this.el.raid.innerHTML = raiding ? '<span class="warn">⚔ Heroes are raiding!</span>' : c ? `⚔ Next raid in ${formatTime(c.nextRaid - game.time)}` : '';
    this.el.clock.textContent = formatTime(game.time);

    for (const [tool, button] of this.toolButtons) button.classList.toggle('active', !this.input.placing && tool === this.input.tool);
    for (const [kind, button] of this.buildButtons) {
      const def = BUILDINGS[kind];
      const locked = def.era > game.era();
      setHtml(button, `${def.name}<small>${locked ? `🔒 ${ERA_NAMES[def.era]}` : formatCost(def.cost)}</small>`);
      button.disabled = locked || !game.canAfford(def.cost);
      button.classList.toggle('active', this.input.placing === kind);
    }
    this.updatePanel(game);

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
        game.status === 'won' ? `You razed the Hero Keep in ${formatTime(game.time)}.` : 'The heroes destroyed your Dungeon Heart.';
    }
  }

  private buildPanel(b: Building): void {
    const def = BUILDINGS[b.kind];
    const own = b.faction === 'keeper';
    this.trainButtons.clear();
    this.techButtons.clear();
    const train = own ? (def.trains ?? []) : [];
    const research = own ? (def.researches ?? []) : [];
    this.el.panel.innerHTML = `
      <h3>${def.name}${own ? '' : ' <span class="dim">(heroes)</span>'}</h3>
      <div data-p="status"></div>
      ${train.length ? `<div class="section">Train</div><div class="buttons">${train.map((k) => `<button data-train="${k}">${UNIT_STATS[k].name}<small>${formatCost(UNIT_STATS[k].cost)}</small></button>`).join('')}</div>` : ''}
      ${research.length ? `<div class="section">Research</div><div class="buttons">${research.map((t) => `<button data-tech="${t}" title="${TECHS[t].description}">${TECHS[t].name}<small></small></button>`).join('')}</div>` : ''}
      ${train.length || research.length ? '<div class="section">Queue <span class="dim">(click to cancel)</span></div><div data-p="queue" class="queue"></div>' : ''}
      ${train.length ? '<div class="dim hint">Right-click the ground to set a rally point.</div>' : ''}
      ${own && b.kind !== 'heart' ? '<button data-demolish="1" class="danger">Demolish</button>' : ''}`;
    this.el.panel.querySelectorAll<HTMLButtonElement>('[data-train]').forEach((e) => this.trainButtons.set(e.dataset.train as UnitKind, e));
    this.el.panel.querySelectorAll<HTMLButtonElement>('[data-tech]').forEach((e) => this.techButtons.set(e.dataset.tech as TechId, e));
    this.panelFor = b.id;
    this.queueKey = '';
  }

  private updatePanel(game: Game): void {
    const b = this.input.selectedBuilding;
    this.el.panel.style.display = b ? 'block' : 'none';
    if (!b) return;
    if (this.panelFor !== b.id) this.buildPanel(b);
    const def = BUILDINGS[b.kind];
    const status = this.el.panel.querySelector<HTMLElement>('[data-p="status"]')!;
    status.textContent = b.built ? `HP ${Math.ceil(b.hp)} / ${b.maxHp}` : `Under construction: ${Math.floor((100 * b.progress) / def.buildTime)}%`;
    const full = b.queue.length >= CONFIG.queueLimit;
    for (const [kind, button] of this.trainButtons) {
      const era = UNIT_ERA[kind] ?? 1;
      button.disabled = !b.built || full || !game.canTrain(kind) || !game.canAfford(UNIT_STATS[kind].cost);
      button.title = game.canTrain(kind) ? '' : `Requires the ${ERA_NAMES[era]}`;
    }
    for (const [tech, button] of this.techButtons) {
      const t = TECHS[tech];
      button.style.display = game.techs.has(tech) ? 'none' : '';
      button.disabled = !b.built || full || !game.canResearch(tech) || !game.canAfford(t.cost);
      const locked = t.era > game.era() ? `🔒 ${ERA_NAMES[t.era]}` : t.requires && !game.techs.has(t.requires) ? `needs ${TECHS[t.requires].name}` : formatCost(t.cost);
      setHtml(button.querySelector('small')!, locked);
    }
    const queue = this.el.panel.querySelector<HTMLElement>('[data-p="queue"]');
    if (!queue) return;
    const key = b.queue.map((q) => (q.type === 'unit' ? q.unit : q.tech)).join(',');
    if (key !== this.queueKey) {
      this.queueKey = key;
      queue.innerHTML = b.queue.length
        ? b.queue.map((q, k) => `<button data-cancel="${k}">${q.type === 'unit' ? UNIT_STATS[q.unit].name : TECHS[q.tech].name}${k === 0 ? '<span class="progress"><span></span></span>' : ''}</button>`).join('')
        : '<span class="dim">empty</span>';
    }
    const head = b.queue[0];
    const bar = queue.querySelector<HTMLElement>('.progress span');
    if (head && bar) {
      const total = head.type === 'unit' ? UNIT_STATS[head.unit].trainTime : TECHS[head.tech].time;
      bar.style.width = `${Math.round(100 * (1 - head.remaining / total))}%`;
    }
  }

  private onPanelClick(e: MouseEvent): void {
    const button = (e.target as HTMLElement).closest('button');
    const b = this.input.selectedBuilding;
    if (!button || !b) return;
    const { train, tech, cancel, demolish } = button.dataset;
    if (train) this.game.queueUnit(b.id, train as UnitKind);
    else if (tech) this.game.queueTech(b.id, tech as TechId);
    else if (cancel) this.game.cancelQueued(b.id, Number(cancel));
    else if (demolish && this.game.demolish(b.id)) this.input.selectedBuildingId = -1;
  }

  private describeHover(game: Game): string {
    if (this.input.placing) {
      const name = BUILDINGS[this.input.placing].name;
      return this.input.placementProblem ? `<span class="warn">${this.input.placementProblem}</span>` : `Click to place the ${name} · Right-click to cancel`;
    }
    const { unit, building, tile } = this.input.hover;
    if (unit) {
      const name = unitName(unit);
      const hp = `HP ${Math.ceil(unit.hp)}/${unit.maxHp}`;
      if (unit.faction === 'hero') return `<b>${name}</b> (hero) · ${hp} · ${unit.stance === 'aggressive' ? 'raiding' : 'guarding'}`;
      if (unit.kind === 'digling') {
        const cargo = RESOURCES.filter((r) => unit.cargo[r] > 0).map((r) => `${Math.floor(unit.cargo[r])} ${RESOURCE_NAMES[r].toLowerCase()}`);
        return `<b>${name}</b> · ${hp} · ${unit.activity}${cargo.length ? ` · carrying ${cargo.join(', ')}` : ''}`;
      }
      return `<b>${name}</b> · ${hp} · ${unit.activity} · ${unit.stance}${unit.retreat ? ' · retreats when hurt' : ''}`;
    }
    if (building) {
      const def = BUILDINGS[building.kind];
      const state = building.built ? `HP ${Math.ceil(building.hp)}/${building.maxHp}` : `under construction (${Math.floor((100 * building.progress) / def.buildTime)}%)`;
      return `<b>${def.name}</b>${building.faction === 'hero' ? ' (heroes)' : ''} · ${state}`;
    }
    if (tile < 0) return '';
    if (!game.revealed[tile]) return game.grid.marked[tile] ? 'Unexplored (marked for digging)' : 'Unexplored';
    let text = TILE_NAME[game.grid.tiles[tile] as Tile];
    if (game.grid.marked[tile]) text += ' (marked for digging)';
    return text;
  }
}
