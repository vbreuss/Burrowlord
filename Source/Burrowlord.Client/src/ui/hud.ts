import type { GameRenderer } from '../render/renderer';
import { BUILDINGS, CHAMPIONS, CONFIG, SPELL_KINDS, SPELLS, ERA_NAMES, RESOURCE_ERA, RESOURCE_NAMES, TECHS, UNIT_ERA, UNIT_STATS, unitName, type TowerAttack } from '../sim/config';
import type { Game } from '../sim/game';
import { OBJECTIVES } from '../sim/objectives';
import { RESOURCES, Tile, type Building, type BuildingKind, type Cost, type QueueItem, type Resource, type SpellKind, type TechId, type Unit, type UnitKind } from '../sim/types';
import { groupMessages, IdleTracker, missingResources, RateTracker } from './feed';
import type { Input } from './input';
import { icon } from './icons';
import { Minimap } from './minimap';
import { BUILDING_ICON, BUILDING_TEXT, COUNTER_HINT, HINT_PRIORITY, HOTKEYS, RESOURCE_COLORS, SPELL_ICON, spellText, TECH_ICON, UNIT_ICON, UNIT_TEXT, UPGRADE_ICON, WALL_ICON } from './text';
import { buildingActions, runAction, trainsFighters, TRAY_SECTIONS, type BuildingAction } from './tools';

const WALL_TEXT = 'Drag over open ground to wall it up again, or over earth to fortify it (both cost stone) so heroes tunnel through far more slowly. Diglings do the work; drag again to cancel. Right-click when done.';
const RESOURCE_TEXT: Record<Resource, string> = {
  gold: 'Every powered Burrow earns a steady trickle; gold seams (the glowing yellow walls) give a bonus.',
  stone: 'Dig plain earth, or let Diglings work a Stone Quarry.',
  iron: 'Dig iron veins (the bluish speckled walls).',
  fungus: `Grown in Fungus Farms, tended by Diglings. Every fighter eats ${CONFIG.fighterUpkeep * 60} per minute for each population slot; without fungus they hit only half as hard.`,
  souls: 'Harvested from slain heroes and razed hero buildings.',
  crystal: 'Dig crystal veins (the glowing pink walls).',
};
const ROMAN = ['', 'I', 'II', 'III', 'IV'];
/** localStorage key set once a player has finished the first-session goals, so later games skip them. */
export const GOALS_DONE_KEY = 'burrowlord.objectivesDone';
/** Seconds the finished goal list lingers before fading away. */
const GOALS_LINGER = 6;
/** Seconds without a job before a Digling counts as idle. */
const IDLE_AFTER = 3;
const TOAST_TTL = 8;

const TILE_NAME: Record<Tile, string> = {
  [Tile.Bedrock]: 'Impenetrable bedrock',
  [Tile.Rock]: `Earth · ${CONFIG.digYield.rock} stone`,
  [Tile.Gold]: `Gold seam · ${CONFIG.digYield.gold} gold`,
  [Tile.Iron]: `Iron vein · ${CONFIG.digYield.iron} iron`,
  [Tile.Floor]: 'Floor',
  [Tile.Fortified]: `Fortified wall · heroes need ${CONFIG.fortifiedDigMul}× as long to tunnel through`,
  [Tile.Granite]: `Granite · very slow to dig; heroes need ${CONFIG.graniteDigMul}× as long`,
  [Tile.Crystal]: `Crystal vein · ${CONFIG.digYield.crystal} crystal`,
  [Tile.Lava]: 'Lava · impassable; burns anyone next to it',
  [Tile.Water]: 'Water · slows walkers; cannot be built on',
  [Tile.Mud]: 'Mud · slows walkers; cannot be built on',
  [Tile.Chasm]: 'Chasm · impassable, but towers shoot across it',
};

function formatTime(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

function resIcon(r: Resource): string {
  return `<i class="ri" style="color:${RESOURCE_COLORS[r]}">${icon(r)}</i>`;
}

function formatCost(cost: Cost, have?: Record<Resource, number>): string {
  return RESOURCES.filter((r) => cost[r])
    .map((r) => `<span class="${have && have[r] < cost[r]! ? 'short' : ''}">${resIcon(r)}${cost[r]}</span>`)
    .join(' ');
}

/** Rewriting unchanged markup every frame would replace the element under the pointer and swallow clicks. */
function setHtml(el: HTMLElement, html: string): void {
  if (el.dataset.html !== html) {
    el.dataset.html = html;
    el.innerHTML = html;
  }
}

function actionKey(a: BuildingAction): string {
  return a.type === 'unit' ? `u:${a.unit}` : a.type === 'tech' ? `t:${a.tech}` : a.type === 'branch' ? `br:${a.branch}` : a.type === 'advance' ? 'adv:' : 'up:';
}

/** Matches the ring colour the tower model shows for each specialisation. */
const BRANCH_ICON = ['#ff5a4a', '#5aa0ff'].map((c) => `<i style="color:${c}">${icon('orb')}</i>`);

function iconOf(a: BuildingAction | QueueItem): string {
  if (a.type === 'unit') return UNIT_ICON[a.unit];
  if (a.type === 'tech') return TECH_ICON[a.tech];
  if (a.type === 'branch') return BRANCH_ICON[a.branch];
  return UPGRADE_ICON;
}

/** Why a building cannot be built yet regardless of where it goes, or null. */
function buildLock(game: Game, kind: BuildingKind): string | null {
  const def = BUILDINGS[kind];
  if (def.era > game.era()) return `Requires the ${ERA_NAMES[def.era]}`;
  if (def.requires && !game.techs.has(def.requires)) return `Requires ${TECHS[def.requires].name} research`;
  return null;
}

/** The special abilities of a tower's attack, in a few words. */
function attackTraits(a: TowerAttack): string[] {
  return [
    a.magic ? 'magic (ignores armor)' : '',
    a.air ? 'hits flyers' : 'ground only',
    a.splash ? `splash ${a.splash}` : '',
    a.chain ? `chains to ${a.chain} more` : '',
    a.multi ? `${a.multi} targets` : '',
    a.slow ? `slows ${a.slow}s` : '',
    a.minRange ? `not within ${a.minRange}` : '',
    a.aura ? 'affects everyone in range' : '',
    a.silence ? 'stops healing' : '',
  ].filter(Boolean);
}

const own = (b: Building) => b.faction === 'keeper';

/** The Ember Core's levels are the eras; any other building's are its upgrades plus its specialisation. */
function levels(game: Game, b: Building): { level: number; max: number } {
  if (b.kind === 'heart') return { level: game.era(), max: ERA_NAMES.length - 1 };
  const def = BUILDINGS[b.kind];
  return { level: b.level, max: 1 + (def.upgrades?.length ?? 0) + (def.branches ? 1 : 0) };
}

export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly trayCards = new Map<BuildingKind, HTMLElement>();
  private readonly minimap: Minimap;
  private readonly rates = new RateTracker();
  private readonly idleTracker = new IdleTracker();
  private idle: Unit[] = [];
  private idleCursor = 0;
  private game!: Game;
  private cardFor = -1;
  private goalsKey = '';
  private goalsHidden = false;
  private goalsDoneAt = -1;
  /** Upgrade level and next era the card was built for: either changes its upgrade button. */
  private cardLevel = '';
  private queueKey = '';
  /** What the pointer rests on in the HUD: "b:kind", "u:kind", "t:tech", "tool:x" or "r:resource". */
  private tip: string | null = null;
  private readonly spellButtons = new Map<SpellKind, HTMLElement>();
  private linkCopiedAt = -Infinity;
  private scoutOpen = true;
  /** Card slot under the pointer, so its tooltip can name the hotkey. */
  private tipSlot: string | null = null;

  constructor(
    root: HTMLElement,
    private readonly input: Input,
    private readonly renderer: GameRenderer,
    getGame: () => Game,
    private readonly actions: { newGame: (seed?: number) => void; toggleMusic: () => void },
  ) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div id="res" class="leather" data-el="res">
        ${RESOURCES.map((r) => `${r === 'iron' ? '<span class="sep"></span>' : ''}<span class="pill" data-res="${r}" data-tip="r:${r}">${resIcon(r)}<b data-el="res-${r}"></b><small data-el="rate-${r}"></small></span>`).join('')}
        <span class="sep"></span>
        <span class="pill" data-tip="r:core">${icon('core')}<b data-el="core"></b><small class="warn" data-el="shards"></small></span>
        <span class="pill" data-tip="r:score">${icon('score')}<b data-el="score"></b></span>
        <span class="pill" data-tip="r:pop">${icon('pop')}<b data-el="pop"></b></span>
        <span class="pill" data-tip="r:power">${icon('power')}<b data-el="power"></b></span>
        <span class="pill idle" data-tip="r:idle" data-el="idle">${icon('idle')}<b data-el="idleCount"></b></span>
      </div>
      <div id="status" class="leather" data-el="status">
        <span class="raid" data-tip="r:wave"><span class="ring" data-el="ring">${icon('wave')}</span><span data-el="raid"></span></span>
      </div>
      <div id="goals" class="leather" data-el="goals"></div>
      <div id="scout" class="leather" data-el="scout">
        <div data-el="scoutBody"></div>
        <button class="call" data-el="callNow" data-tip="r:call"></button>
      </div>
      <div id="toasts" data-el="toasts"></div>
      <div id="card" class="leather" data-el="card"></div>
      <div id="stack">
        <div id="hand" class="leather" data-el="hand"></div>
        <div id="selection" class="leather" data-el="selection">
          <span data-el="selCount"></span>
          <button class="btn" data-el="selAggressive"><kbd>F</kbd>Attack</button>
          <button class="btn" data-el="selGuard"><kbd>G</kbd>Guard here</button>
          <button class="btn" data-el="selRetreat"><kbd>R</kbd><span data-el="selRetreatLabel"></span></button>
        </div>
        <div id="tray" class="leather" data-el="tray"><button class="close" data-el="trayClose" title="Close">×</button></div>
      </div>
      <div id="dock" class="leather" data-el="dock"></div>
      <div id="right">
        <div id="info" class="parchment" data-el="info"></div>
        <div id="mapframe" class="leather" data-el="mapframe"></div>
      </div>
      <div id="help" class="parchment" data-el="help">
        <button class="close" data-el="helpClose" title="Close">×</button>
        <h4>How to rule</h4>
        <div class="keys">
          <b>Drag over earth</b><span>mark it for digging · Diglings dig and haul</span>
          <b>Click a creature or drag over floor</b><span>select · right-click: move / attack / man a tower</span>
          <b>Drag a creature</b><span>carry it in your hand · release on red floor to drop</span>
          <b>Right-click a creature</b><span>slap</span>
          <b><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></b><span>build menus for buildings, towers and traps</span>
          <b>Click a building</b><span>train, research, upgrade, move or demolish (<kbd>Del</kbd>)</span>
          <b><kbd>Q</kbd> <kbd>E</kbd> <kbd>T</kbd> <kbd>Y</kbd> <kbd>U</kbd> …</b><span>slots in the build menu or building card</span>
          <b>Right-click ground</b><span>rally point, with a War Pit or Spire selected</span>
          <b>Heroes at the Core</b><span>steal a shard of it, Thieves raid your stores: catch them before they reach their portal</span>
          <b><kbd>F</kbd> <kbd>G</kbd> <kbd>R</kbd></b><span>selected creatures attack / guard / retreat when hurt</span>
          <b><kbd>4</kbd> <kbd>5</kbd> <kbd>6</kbd></b><span>spells for mana, then click a target · right-click a spell button: empower it with souls</span>
          <b>WASD · arrows · screen edge · minimap</b><span>move the view · wheel: zoom</span>
          <b><kbd>Space</kbd> <kbd>Esc</kbd> <kbd>M</kbd> <kbd>H</kbd></b><span>pause · menu · music · this help</span>
        </div>
      </div>
      <div id="overlay" data-el="overlay"><div class="panel leather" data-el="overlayPanel"><h1 data-el="overlayTitle"></h1><p data-el="overlayText"></p><div class="stats" data-el="overlayStats"></div><div class="row"><button class="btn primary" data-el="endless">Continue with endless waves</button><button class="btn" data-el="retry">Retry this map</button><button class="btn" data-el="newMap">New map</button></div></div></div>
      <div id="menu" data-el="menu"><div class="panel leather"><button class="close" data-el="menuClose" title="Resume">×</button><h2>Paused</h2><button class="btn primary" data-el="resume">Resume <kbd>Esc</kbd></button><button class="btn" data-el="menuHelp">How to rule <kbd>H</kbd></button><button class="btn" data-el="menuMusic"></button><button class="btn" data-el="menuGoals">Show goals</button><button class="btn" data-el="seed" title="The same number always makes the same map and waves."></button><hr><button class="btn" data-el="restartMap">Restart this map</button><button class="btn" data-el="menuNewMap">New map</button><button class="btn danger" data-el="quit">Quit</button></div></div>
      <div id="paused" class="leather" data-el="paused">PAUSED<small>Space to resume</small></div>`,
    );
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((e) => (this.el[e.dataset.el!] = e));
    this.minimap = new Minimap(this.el.mapframe, renderer, getGame);

    TRAY_SECTIONS.forEach((section, s) => this.round(section.icon, String(s + 1), `menu:${s}`).addEventListener('click', () => this.input.toggleTray(s)));
    this.el.dock.insertAdjacentHTML('beforeend', '<span class="sep"></span><div class="manabar" data-tip="spell:mana"><i data-el="manaFill"></i></div>');
    SPELL_KINDS.forEach((kind, k) => {
      const b = this.round(SPELL_ICON[kind], String(k + 4), `spell:${kind}`);
      b.classList.add('spell');
      b.insertAdjacentHTML('beforeend', '<span class="cd"></span><span class="mp"></span><span class="lv"></span>');
      b.addEventListener('click', () => this.input.toggleSpell(kind));
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        getGame().empowerSpell(kind);
      });
      this.spellButtons.set(kind, b);
    });
    root.querySelectorAll<HTMLElement>('[data-el="manaFill"]').forEach((e) => (this.el.manaFill = e));

    TRAY_SECTIONS.forEach((section, s) => {
      this.el.tray.insertAdjacentHTML('beforeend', `<div class="tsec" data-section="${s}"><h5>${section.title}</h5><div class="trow"></div></div>`);
      const row = this.el.tray.lastElementChild!.querySelector<HTMLElement>('.trow')!;
      section.items.forEach((item, k) => {
        const card = document.createElement('div');
        card.className = 'bcard';
        if (item === 'wall') {
          card.dataset.tip = 'tool:wall';
          card.innerHTML = `<kbd>${HOTKEYS[k]}</kbd><div class="ic">${WALL_ICON}</div><div class="nm">Walls</div><div class="ct">${formatCost(CONFIG.fortifyCost)}</div>`;
          card.addEventListener('click', () => this.input.chooseTool(item));
        } else {
          card.dataset.tip = `b:${item}`;
          card.innerHTML = `<kbd>${HOTKEYS[k]}</kbd><div class="ic">${BUILDING_ICON[item]}</div><div class="nm">${BUILDINGS[item].name}</div><div class="ct"></div>`;
          card.addEventListener('click', () => this.input.startPlacing(item));
          this.trayCards.set(item, card);
        }
        row.appendChild(card);
      });
    });

    this.el.callNow.addEventListener('click', () => getGame().waves?.callEarly(getGame()));
    this.el.status.addEventListener('click', () => (this.scoutOpen = !this.scoutOpen));
    for (const panel of [this.el.res, this.el.status, this.el.scout, this.el.dock, this.el.tray, this.el.card]) {
      panel.addEventListener('pointerover', (e) => {
        const target = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
        this.tip = target?.dataset.tip ?? null;
        this.tipSlot = target?.dataset.slot ?? null;
      });
      panel.addEventListener('pointerleave', () => (this.tip = this.tipSlot = null));
    }
    this.el.card.addEventListener('click', (e) => this.onCardClick(e));
    this.el.endless.addEventListener('click', () => getGame().continueEndless());
    this.el.retry.addEventListener('click', () => this.actions.newGame(getGame().seed));
    this.el.newMap.addEventListener('click', () => this.actions.newGame());
    this.el.resume.addEventListener('click', () => (this.input.menuOpen = false));
    this.el.menuClose.addEventListener('click', () => (this.input.menuOpen = false));
    this.el.menuMusic.addEventListener('click', () => this.actions.toggleMusic());
    this.el.menuGoals.addEventListener('click', () => {
      getGame().showObjectives();
      this.goalsHidden = false;
      this.input.menuOpen = false;
    });
    this.el.goals.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('[data-goal-close]')) {
        this.goalsHidden = true;
        return;
      }
      const game = getGame();
      const row = target.closest<HTMLElement>('[data-goal]');
      const spot = row && Number(row.dataset.goal) === game.objective ? OBJECTIVES[game.objective].focus(game) : null;
      if (spot) this.renderer.focus(spot.x, spot.y);
    });
    this.el.menuHelp.addEventListener('click', () => {
      this.input.menuOpen = false;
      this.input.helpOpen = true;
    });
    this.el.helpClose.addEventListener('click', () => (this.input.helpOpen = false));
    this.el.trayClose.addEventListener('click', () => (this.input.tray = -1));
    this.el.restartMap.addEventListener('click', () => this.actions.newGame(getGame().seed));
    this.el.menuNewMap.addEventListener('click', () => this.actions.newGame());
    this.el.quit.addEventListener('click', () => {
      this.input.menuOpen = false;
      getGame().abandon();
    });
    this.el.seed.addEventListener('click', () => {
      const game = getGame();
      const copied = navigator.clipboard?.writeText(location.href) ?? Promise.reject(new Error('no clipboard'));
      copied.then(
        () => (this.linkCopiedAt = performance.now()),
        () => game.log(`Could not copy the link. Share map #${game.seed}: ${location.href}`),
      );
    });
    this.el.idle.addEventListener('click', () => {
      if (!this.idle.length) return;
      const u = this.idle[this.idleCursor++ % this.idle.length];
      this.renderer.focus(u.x, u.y);
    });
    this.el.selAggressive.addEventListener('click', () => this.input.setStance('aggressive'));
    this.el.selGuard.addEventListener('click', () => this.input.setStance('guard'));
    this.el.selRetreat.addEventListener('click', () => this.input.toggleRetreat());
  }

  private updateGoals(game: Game): void {
    const panel = this.el.goals;
    const finished = game.objective >= OBJECTIVES.length;
    if (finished && this.goalsDoneAt < 0) {
      this.goalsDoneAt = game.time;
      localStorage.setItem(GOALS_DONE_KEY, '1');
    }
    const faded = finished && game.time - this.goalsDoneAt > GOALS_LINGER;
    const visible = game.objective >= 0 && !this.goalsHidden && !this.input.helpOpen && !faded;
    panel.style.display = visible ? 'block' : 'none';
    panel.classList.toggle('fading', finished && game.time - this.goalsDoneAt > GOALS_LINGER - 2);
    const key = String(game.objective);
    if (!visible || key === this.goalsKey) return;
    this.goalsKey = key;
    const rows = OBJECTIVES.map((o, k) => {
      const state = k < game.objective ? 'done' : k === game.objective ? 'now' : '';
      return `<div class="goal ${state}" data-goal="${k}"><span class="box">${k < game.objective ? '✓' : ''}</span><span>${o.text}</span><span class="reward">${resIcon(o.reward.resource)}+${o.reward.amount}</span></div>`;
    });
    panel.innerHTML = `<button class="close" data-goal-close title="Hide goals">×</button><h4>Rise, Burrowlord</h4>${rows.join('')}${finished ? '<p class="stands">Your dungeon stands.</p>' : ''}`;
  }

  update(game: Game, paused: boolean, musicOn: boolean): void {
    if (this.game !== game) {
      this.cardFor = -1;
      this.goalsKey = '';
      this.goalsHidden = false;
      this.goalsDoneAt = -1;
    }
    this.updateGoals(game);
    this.game = game;
    const tipCost = this.tipCost();
    const short = tipCost ? missingResources(game.resources, tipCost) : [];
    const rates = this.rates.update(game.time, game.earned);
    for (const r of RESOURCES) {
      this.el[`res-${r}`].textContent = String(Math.floor(game.resources[r]));
      const eaten = r === 'fungus' ? Math.round(game.upkeep() * 60) : 0;
      this.el[`rate-${r}`].textContent = [rates[r] >= 1 ? `+${Math.round(rates[r])}` : '', eaten > 0 ? `−${eaten}` : ''].filter(Boolean).join(' ');
      this.el[`res-${r}`].parentElement!.classList.toggle('short', short.includes(r) || (r === 'fungus' && game.hungry) || (r === 'stone' && game.resources.stone >= game.stoneCap()));
      this.el[`res-${r}`].parentElement!.classList.toggle('locked', game.era() < RESOURCE_ERA[r]);
    }
    this.el.core.textContent = String(Math.max(0, Math.ceil(game.heart.hp)));
    const loose = game.shardsAtLarge();
    setHtml(this.el.shards, loose.count > 0 ? `${icon('shard')}${loose.count} (−${loose.amount})` : '');
    this.el.score.textContent = String(game.score());
    setHtml(this.el.seed, performance.now() - this.linkCopiedAt < 2000 ? '✓ Link copied' : `${icon('map')} Copy link to map #${game.seed}`);
    this.el.core.parentElement!.classList.toggle('short', game.heart.hp <= game.heart.maxHp * 0.3);
    const housed = game.popUsed() >= game.popCap();
    this.el.pop.textContent = `${game.popUsed()}/${game.popCap()}`;
    this.el.pop.parentElement!.classList.toggle('short', housed);
    const dark = game.buildings.filter((b) => b.built && !game.isPowered(b)).length;
    const cut = game.links.filter((l) => l.hp <= 0).length;
    this.el.power.textContent = [dark ? `${dark} unpowered` : '', cut ? `${cut} cut` : ''].filter(Boolean).join(' · ');
    this.el.power.parentElement!.classList.add('short');
    this.el.power.parentElement!.style.display = dark + cut > 0 ? '' : 'none';
    this.idle = this.idleTracker.update(game.time, game.units, IDLE_AFTER);
    this.el.idle.style.display = this.idle.length ? '' : 'none';
    this.el.idleCount.textContent = `${this.idle.length} idle`;

    const era = game.era();
    const w = game.waves;
    if (w) {
      const raiders = game.heroes().filter((h) => h.stance === 'aggressive').length;
      const interval = w.sent === 0 ? CONFIG.waveFirst : CONFIG.waveInterval;
      const left = w.nextAt - game.time;
      const now = raiders > 0 ? `<span class="warn">${raiders} left</span> · ` : '';
      const of = game.endless ? '' : `/${CONFIG.waveCount}`;
      const last = !game.endless && w.sent >= CONFIG.waveCount;
      setHtml(this.el.raid, last ? `${now}Last wave!` : `${now}<b>${w.next.number}${of}</b><span class="timer">${formatTime(left)}</span>`);
      this.el.ring.style.background = `conic-gradient(#ff5a44 0 ${Math.round(100 * Math.min(1, Math.max(0, 1 - left / interval)))}%, #ffffff18 0)`;
      this.updateScout(game, last);
    }

    const placingMenu = this.input.placing ? TRAY_SECTIONS.findIndex((s) => s.items.includes(this.input.placing!)) : this.input.tool === 'wall' ? 0 : -1;
    TRAY_SECTIONS.forEach((_, s) => this.el.dock.querySelector(`[data-tip="menu:${s}"]`)!.classList.toggle('on', this.input.tray === s || (!this.input.trayOpen && placingMenu === s)));
    this.el.manaFill.style.width = `${(100 * game.mana) / CONFIG.manaMax}%`;
    for (const [kind, b] of this.spellButtons) {
      const total = game.spellStat(kind, 'cooldown');
      b.querySelector<HTMLElement>('.cd')!.style.setProperty('--p', `${total > 0 ? (100 * game.spellCooldown[kind]) / total : 0}%`);
      b.querySelector<HTMLElement>('.mp')!.textContent = String(game.spellStat(kind, 'mana'));
      b.querySelector<HTMLElement>('.lv')!.textContent = game.spellLevel[kind] > 1 ? ROMAN[game.spellLevel[kind]] : '';
      b.classList.toggle('on', this.input.spell === kind);
      b.classList.toggle('off', game.mana < game.spellStat(kind, 'mana') || game.spellCooldown[kind] > 0);
    }
    this.el.tray.querySelectorAll<HTMLElement>('.tsec').forEach((sec) => (sec.style.display = Number(sec.dataset.section) === this.input.tray ? '' : 'none'));
    this.el.menuMusic.innerHTML = `Music: ${musicOn ? 'on' : 'off'} <kbd>M</kbd>`;
    this.el.help.style.display = this.input.helpOpen ? 'block' : 'none';

    this.el.tray.style.display = this.input.trayOpen ? 'flex' : 'none';
    for (const [kind, card] of this.trayCards) {
      const def = BUILDINGS[kind];
      const locked = !!buildLock(game, kind);
      const why = def.era > era ? ERA_NAMES[def.era] : def.requires ? TECHS[def.requires].name : '';
      setHtml(card.querySelector<HTMLElement>('.ct')!, locked ? `<span class="why">${icon('lock')} ${why}</span>` : formatCost(def.cost, game.resources));
      card.classList.toggle('locked', locked);
      card.classList.toggle('poor', !locked && !game.canAfford(def.cost));
    }

    this.updateCard(game);
    this.updateToasts(game);

    const selected = game.commandable([...this.input.selection]);
    this.el.selection.style.display = selected.length ? 'flex' : 'none';
    if (selected.length) {
      const guarding = selected.filter((u) => u.stance === 'guard').length;
      this.el.selCount.textContent = `${selected.length} selected${guarding ? ` · ${guarding} guarding` : ''}`;
      this.el.selRetreatLabel.textContent = `Retreat when hurt: ${selected.every((u) => u.retreat) ? 'on' : selected.some((u) => u.retreat) ? 'some' : 'off'}`;
    }
    setHtml(this.el.hand, game.hand.length ? `${icon('hand')} Holding: ${game.hand.map(unitName).join(', ')} · right-click red floor to drop · drag more creatures to pick them up` : '');
    this.el.hand.style.display = game.hand.length ? 'block' : 'none';

    const tip = this.describeTip(game);
    const key = this.tipSlot ? HOTKEYS[Number(this.tipSlot)] : undefined;
    const info = (tip && key ? tip.replace('</b>', `</b> <kbd>${key}</kbd>`) : tip) ?? this.describeHover(game);
    setHtml(this.el.info, info);
    this.el.info.style.display = info ? 'block' : 'none';
    this.minimap.draw(performance.now() / 1000);
    this.el.paused.style.display = paused && !this.input.menuOpen && game.status === 'playing' ? 'block' : 'none';
    this.el.menu.style.display = this.input.menuOpen && game.status === 'playing' ? 'flex' : 'none';

    this.el.overlay.style.display = game.status === 'playing' ? 'none' : 'flex';
    if (game.status !== 'playing') {
      const won = game.status === 'won';
      const waves = game.waves?.cleared(game) ?? 0;
      this.el.overlayPanel.className = `panel leather ${won ? 'won' : game.abandoned ? '' : 'lost'}`;
      this.el.overlayTitle.textContent = won ? 'Victory!' : game.abandoned ? 'Run ended' : 'Defeat';
      this.el.overlayText.textContent = won
        ? `You survived all ${CONFIG.waveCount} waves. Keep going for a higher score?`
        : game.abandoned
          ? 'You left your dungeon to the heroes.'
          : 'The heroes destroyed your Ember Core.';
      const stats: [string, string | number][] = [
        ['Score', game.score()],
        ['Waves', game.endless ? waves : `${waves}/${CONFIG.waveCount}`],
        ['Time', formatTime(game.time)],
        ['Map', `#${game.seed}`],
      ];
      setHtml(this.el.overlayStats, stats.map(([label, value]) => `<div><b>${value}</b><small>${label}</small></div>`).join(''));
      this.el.endless.style.display = won ? '' : 'none';
      this.el.retry.classList.toggle('primary', !won);
    }
  }

  private round(icon: string, key: string, tip: string): HTMLElement {
    const b = document.createElement('button');
    b.className = 'round';
    b.dataset.tip = tip;
    b.innerHTML = `${icon}<kbd>${key}</kbd>`;
    this.el.dock.appendChild(b);
    return b;
  }

  private updateToasts(game: Game): void {
    const toasts = groupMessages(game.messages, game.time, TOAST_TTL, 4);
    setHtml(
      this.el.toasts,
      toasts.map((t) => `<div class="toast leather">${t.text}${t.count > 1 ? `<span class="n">×${t.count}</span>` : ''}</div>`).join(''),
    );
    this.el.toasts.querySelectorAll<HTMLElement>('.toast').forEach((e, k) => (e.style.opacity = String(Math.min(1, (TOAST_TTL - toasts[k].age) / 2))));
  }

  private buildCard(b: Building): void {
    const def = BUILDINGS[b.kind];
    const actions = buildingActions(b);
    const units = actions.filter((a) => a.type === 'unit');
    const techs = actions.filter((a) => a.type === 'tech');
    const upgrades = actions.filter((a) => a.type === 'upgrade' || a.type === 'advance');
    const era = this.game.nextEra();
    const branches = actions.filter((a) => a.type === 'branch');
    const slot = (a: BuildingAction) => {
      const k = actions.indexOf(a);
      return `<button class="round" data-slot="${k}" data-tip="${actionKey(a)}">${iconOf(a)}<kbd>${HOTKEYS[k] ?? ''}</kbd></button>`;
    };
    const levelUp = (a: BuildingAction) => {
      const k = actions.indexOf(a);
      const tip = a.type === 'advance' ? `t:${era ?? 'era4'}` : actionKey(a);
      const label = a.type === 'branch' ? BRANCH_ICON[a.branch] : icon('upgrade');
      return `<button class="btn" data-slot="${k}" data-tip="${tip}">${label}</button>`;
    };
    this.el.card.innerHTML = `
      <button class="close" data-close="1" title="Close">×</button>
      <h3 data-tip="c:about">${BUILDING_ICON[b.kind]} <span data-c="name"></span>${own(b) ? '' : ' <span class="dim">· heroes</span>'}</h3>
      <div class="hp"><span data-c="hp"></span><b data-c="status"></b></div>
      ${own(b) && levels(this.game, b).max > 1 ? `<div class="lvl"><span class="pips" data-c="pips" data-tip="c:level"></span><span data-c="upgrade">${upgrades.map(levelUp).join('')}</span><span data-c="branch">${branches.map(levelUp).join(' ')}</span></div>` : ''}
      ${def.attack ? '<div class="chips" data-c="tower"></div>' : ''}
      ${own(b) ? '<div class="chips" data-c="power"></div>' : ''}
      ${own(b) && def.garrison ? `<div class="q">Garrison <span class="dim" data-c="room"></span></div><div class="row" data-c="garrison"></div>` : ''}
      ${units.length ? `<div class="q">Train${trainsFighters(b) ? ' <span class="dim">· right-click ground or a tower: rally point</span>' : ''}</div><div class="row">${units.map(slot).join('')}</div>` : ''}
      ${techs.length ? `<div class="q">Research</div><div class="row">${techs.map(slot).join('')}</div>` : ''}
      ${actions.length ? '<div data-c="queueBox"><div class="q">Queue</div><div class="row" data-c="queue"></div></div>' : ''}
      ${b.faction === 'keeper' && b.kind !== 'heart' ? '<div class="row"><button class="btn" data-move="1" data-tip="move:">Move</button><button class="btn danger" data-demolish="1">Demolish</button></div>' : ''}`;
    this.cardFor = b.id;
    this.cardLevel = `${b.level}/${this.game.nextEra()}`;
    this.queueKey = 'unset';
  }

  private updateCard(game: Game): void {
    const b = this.input.selectedBuilding;
    this.el.card.style.display = b ? 'block' : 'none';
    if (!b) return;
    if (this.cardFor !== b.id || this.cardLevel !== `${b.level}/${game.nextEra()}`) this.buildCard(b);
    const def = BUILDINGS[b.kind];
    const ratio = b.built ? b.hp / b.maxHp : b.progress / def.buildTime;
    this.el.card.querySelector<HTMLElement>('[data-c="hp"]')!.style.width = `${Math.round(100 * ratio)}%`;
    const card = this.el.card;
    const part = (name: string) => card.querySelector<HTMLElement>(`[data-c="${name}"]`);
    part('name')!.textContent = b.branch >= 0 && def.branches ? def.branches[b.branch].name : (game.reachedUpgrades(b).at(-1)?.name ?? def.name);
    const trapState = def.trap && b.built ? (b.cooldown > 0 ? ` · re-arming ${Math.ceil(b.cooldown)}s` : ' · armed') : '';
    part('status')!.textContent = b.built ? `${Math.ceil(b.hp)} / ${Math.round(b.maxHp)}${trapState}` : `Building · ${Math.floor(100 * ratio)}%`;
    const pips = part('pips');
    if (pips) {
      const { level, max } = levels(game, b);
      const diamonds = Array.from({ length: max }, (_, k) => `<i class="${k < level ? 'on' : ''}"></i>`).join('');
      setHtml(pips, `${diamonds}${b.kind === 'heart' ? ` ${ERA_NAMES[level]}` : ''}`);
    }
    const chip = (tip: string, text: string) => `<span class="chip" data-tip="c:${tip}">${text}</span>`;
    const towerLine = part('tower');
    if (towerLine) {
      const links = game.towerLinks(b).length;
      const traits = attackTraits(game.towerAttack(b)!).map((t) => `<span class="chip tag">${t}</span>`);
      const empty = own(b) && def.garrison && b.garrison.length === 0 ? `<span class="chip warn" data-tip="c:garrison">Unmanned · ${Math.round(CONFIG.unmannedDamageMul * 100)}% damage</span>` : '';
      setHtml(
        towerLine,
        [chip('damage', `${icon('damage')} ${Math.round(game.towerDamage(b))}`), chip('range', `${icon('range')} ${game.towerRange(b)}`), own(b) && def.links && links ? chip('links', `${icon('link')} ${links} · +${Math.round(links * CONFIG.towerLinkBonus * 100)}%`) : '', ...traits, empty].join(''),
      );
    }
    const powerLine = part('power');
    if (powerLine) {
      const bits: string[] = [];
      const reached = game.reachedUpgrades(b);
      const bonus = reached.at(-1);
      const houses = (def.pop ?? 0) + reached.reduce((s, u) => s + (u.pop ?? 0), 0);
      if (houses) bits.push(chip('houses', `${icon('pop')} ${houses}`));
      if (def.heals) bits.push(chip('heals', `${icon('heal')} ${game.healRadius(b)}${bonus?.healMul ? ` · +${Math.round((bonus.healMul - 1) * 100)}%` : ''}`));
      if (b.kind === 'heart' || def.relay) {
        const cut = game.links.filter((l) => (l.a === b.id || l.b === b.id) && l.hp <= 0).length;
        bits.push(chip('power', `${icon('power')} ${game.supplyRadius(b)}`));
        if (cut) bits.push(`<span class="chip warn" data-tip="c:power">${cut} line${cut > 1 ? 's' : ''} cut</span>`);
      }
      if (b.kind !== 'heart' && !game.isPowered(b)) bits.push(`<span class="chip warn" data-tip="c:unpowered">${icon('power')} No power${b.built ? ' · crumbling' : ''}</span>`);
      setHtml(powerLine, bits.join(''));
      powerLine.style.display = bits.length ? '' : 'none';
    }
    const garrison = part('garrison');
    if (garrison) {
      part('room')!.textContent = `· ${b.garrison.length} / ${def.garrison}`;
      const seats = b.garrison.map((u) => `<span class="round small" title="${unitName(u)}">${UNIT_ICON[u.kind]}</span>`);
      for (let k = b.garrison.length; k < def.garrison!; k++) seats.push('<span class="round small seat" data-tip="c:garrison"></span>');
      setHtml(garrison, `${seats.join('')}${b.garrison.length ? '<button class="btn danger" data-release="1">Release</button>' : ''}`);
    }

    const actions = buildingActions(b);
    const full = b.queue.length >= CONFIG.queueLimit;
    card.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((button) => {
      const a = actions[Number(button.dataset.slot)];
      if (a.type === 'unit') {
        button.disabled = !b.built || !game.isPowered(b) || full || !game.trainable(b).includes(a.unit) || !game.canTrain(a.unit) || !game.canAfford(UNIT_STATS[a.unit].cost);
      } else if (a.type === 'tech') {
        button.style.display = game.techs.has(a.tech) ? 'none' : '';
        button.disabled = !b.built || !game.isPowered(b) || full || !game.canResearch(a.tech) || !game.canAfford(TECHS[a.tech].cost);
      } else if (a.type === 'advance') {
        const era = game.nextEra();
        button.disabled = !b.built || full || !era || !game.canResearch(era) || !game.canAfford(TECHS[era].cost);
      } else if (a.type === 'branch') {
        button.disabled = full || !game.canBranch(b, a.branch) || !game.canAfford(def.branches![a.branch].cost);
      } else {
        const up = game.nextUpgrade(b);
        button.disabled = full || !up || !game.canUpgrade(b) || !game.canAfford(up.cost);
      }
    });
    const upgradeRow = part('upgrade');
    if (upgradeRow) upgradeRow.style.display = game.nextUpgrade(b) || (actions.some((a) => a.type === 'advance') && game.nextEra()) ? '' : 'none';
    const branchRow = part('branch');
    if (branchRow) branchRow.style.display = b.level === 2 && b.branch < 0 ? '' : 'none';

    const queue = part('queue');
    if (queue) {
      const key = b.queue.map((q) => q.type + (q.type === 'unit' ? q.unit : q.type === 'tech' ? q.tech : '')).join(',');
      if (key !== this.queueKey) {
        this.queueKey = key;
        queue.innerHTML = b.queue.map((q, k) => `<button class="round small" data-cancel="${k}" title="Click to cancel">${iconOf(q)}</button>`).join('');
      }
      part('queueBox')!.style.display = b.queue.length ? '' : 'none';
      const head = b.queue[0];
      const first = queue.querySelector<HTMLElement>('[data-cancel="0"]');
      if (head && first) {
        const total =
          head.type === 'unit' ? UNIT_STATS[head.unit].trainTime : head.type === 'tech' ? TECHS[head.tech].time : head.type === 'branch' ? def.branches![head.branch].time : (game.nextUpgrade(b)?.time ?? 1);
        first.style.background = `conic-gradient(#66ff88 0 ${Math.round(100 * (1 - head.remaining / total))}%, #ffffff12 0)`;
      }
    }

    const c = game.center(b);
    const p = this.renderer.worldToScreen(c.x + b.size / 2, 1.5, c.y);
    const w = this.el.card.offsetWidth;
    const h = this.el.card.offsetHeight;
    this.el.card.style.left = `${Math.min(window.innerWidth - w - 8, Math.max(8, p.x + 30))}px`;
    this.el.card.style.top = `${Math.min(window.innerHeight - h - 90, Math.max(64, p.y - h / 2))}px`;
  }

  private onCardClick(e: MouseEvent): void {
    const button = (e.target as HTMLElement).closest('button');
    const b = this.input.selectedBuilding;
    if (!button || !b) return;
    const { slot, cancel, demolish, release, move, close } = button.dataset;
    if (close) this.input.selectedBuildingId = -1;
    else if (slot) runAction(this.game, b, buildingActions(b)[Number(slot)]);
    else if (move) this.input.startMoving(b);
    else if (cancel) this.game.cancelQueued(b.id, Number(cancel));
    else if (release) this.game.releaseGarrison(b.id);
    else if (demolish && this.game.demolish(b.id)) this.input.selectedBuildingId = -1;
  }

  private tipCost(): Cost | null {
    const [kind, id] = (this.tip ?? '').split(':');
    if (kind === 'b') return BUILDINGS[id as BuildingKind].cost;
    if (kind === 'u') return UNIT_STATS[id as UnitKind].cost;
    if (kind === 't') return TECHS[id as TechId].cost;
    if (kind === 'up') return this.selectedUpgrade()?.cost ?? null;
    if (kind === 'br') return this.selectedBranch(Number(id))?.cost ?? null;
    return null;
  }

  private selectedUpgrade() {
    const b = this.input.selectedBuilding;
    return b ? this.game.nextUpgrade(b) : undefined;
  }

  private selectedBranch(branch: number) {
    const b = this.input.selectedBuilding;
    return b ? BUILDINGS[b.kind].branches?.[branch] : undefined;
  }

  private describeTip(game: Game): string | null {
    if (!this.tip) return null;
    const [kind, id] = this.tip.split(':');
    const have = game.resources;
    if (kind === 'r') {
      if (id === 'wave' && game.waves) {
        if (!game.endless && game.waves.sent >= CONFIG.waveCount) return `<b>Last wave</b><br>No more waves are coming. Beat the heroes still on their way and the dungeon is yours.`;
        const w = game.waves.next;
        const rows = w.groups.map((g) => `<br>${UNIT_ICON[g.kind]} ${g.count}× <b>${UNIT_STATS[g.kind].name}</b> · ${UNIT_TEXT[g.kind] ?? ''} ${UNIT_STATS[g.kind].breach ? `<span class="dim">(${icon('core')}-${UNIT_STATS[g.kind].breach})</span>` : ""}`).join('');
        const tough = w.hpMul > 1 ? `<br><span class="dim">Heroes have +${Math.round((w.hpMul - 1) * 100)}% health.</span>` : '';
        return `<b>Wave ${w.number}</b>${rows}${tough}<br><span class="dim">They follow the red arrows to your Ember Core. Click to show or hide the wave details.</span>`;
      }
      if (id === 'call') return `<b>Call the wave now</b><br>Send the next wave at once and get ${CONFIG.callEarlyGoldPerSec} gold for every second left on the timer (up to ${CONFIG.waveInterval}).`;
      if (id === 'score') return `<b>Score</b><br>100 for every wave beaten, plus what is left of your Ember Core. Same map seed, same waves: compare with friends.`;
      if (id === 'core') {
        const loose = game.shardsAtLarge();
        const atLarge = loose.count > 0 ? `<br><span class="warn">${loose.count} shard${loose.count > 1 ? 's' : ''} at large: the Core loses ${loose.amount} if they reach the portal.</span>` : '';
        return `<b>Ember Core</b><br>Every hero that reaches the Core tears out a shard and runs back to its portal. If it gets through, the Core loses that much for good. Kill it and it drops the shard, which drifts slowly home; other heroes can snatch it up on the way. At zero the dungeon falls.${atLarge}`;
      }
      if (id === 'idle') return '<b>Idle Diglings</b><br>They have had nothing to do for a while. Click to jump to them one by one; mark walls to dig or place buildings to keep them busy.';
      if (id === 'pop') return '<b>Population</b><br>Every creature takes room. Build or upgrade Burrows to house more.';
      if (id === 'power')
        return '<b>Power</b><br>The Ember Core powers everything near it; its reach grows with each era. Ember Braziers carry it further and link to every brazier in reach, so extra links make the grid harder to cut. Heroes hack at power lines; Diglings repair them. Unpowered buildings stop working and slowly crumble.';
      const r = id as Resource;
      const tier = RESOURCE_ERA[r] === 1 ? 'Basic resource: never runs out.' : `Rare resource: needed from Era ${ROMAN[RESOURCE_ERA[r]]} (${ERA_NAMES[RESOURCE_ERA[r]]}) on.`;
      const stored = r === 'stone' ? `<br>Stored: <b>${Math.floor(game.resources.stone)} / ${game.stoneCap()}</b>. Each Storage Pit holds ${CONFIG.stonePerPit} more; stone beyond that is lost.` : '';
      return `<b>${RESOURCE_NAMES[r]}</b><br><span class="dim">${tier}</span><br>${RESOURCE_TEXT[r]}${stored}<br><span class="dim">Number after the amount: income per minute${r === 'fungus' ? ', then what your fighters eat per minute' : ''}.</span>`;
    }
    if (kind === 'spell') {
      if (id === 'mana') return `<b>Mana</b> ${Math.floor(game.mana)} / ${CONFIG.manaMax}<br>The Ember Core makes ${game.manaRegen()} mana per second, more in every era. Spend it on spells (keys 4, 5, 6).`;
      const s = id as SpellKind;
      const level = game.spellLevel[s];
      const key = SPELL_KINDS.indexOf(s) + 4;
      const next = CONFIG.spellEmpowerCost[level - 1];
      const empower = next === undefined ? '<br><span class="dim">Fully empowered.</span>' : `<br><span class="dim">Right-click: empower to level ${level + 1} for ${formatCost({ souls: next }, game.resources)}: ${spellText(s, level + 1)}</span>`;
      return `<b>${SPELLS[s].name}</b> <kbd>${key}</kbd> ${level > 1 ? `level ${level}` : ''}<br>${spellText(s, level)}<div class="cost">${game.spellStat(s, 'mana')} mana · ${game.spellStat(s, 'cooldown')}s cooldown</div>${empower}`;
    }
    if (kind === 'c') {
      const b = this.input.selectedBuilding;
      if (!b) return null;
      const def = BUILDINGS[b.kind];
      const lines = game.links.filter((l) => l.a === b.id || l.b === b.id);
      const cut = lines.filter((l) => l.hp <= 0).length;
      const { level, max } = levels(game, b);
      const texts: Record<string, string> = {
        about: `<b>${def.name}</b><br>${BUILDING_TEXT[b.kind]}`,
        level:
          b.kind === 'heart'
            ? `<b>Era ${ROMAN[level]} of ${ROMAN[max]} · ${ERA_NAMES[level]}</b><br>Upgrading the Ember Core advances your era and unlocks new buildings, towers and creatures.`
            : `<b>Level ${level} of ${max}</b><br>${level >= max ? 'Fully upgraded.' : def.branches && level === max - 1 ? 'Specialise it into one of two kinds to finish it.' : 'Upgrade it to make it stronger.'}`,
        damage: '<b>Damage</b><br>Per shot, with upgrades, crew and links included.',
        range: `<b>Range</b><br>Shoots heroes within ${game.towerRange(b)} tiles.`,
        links: `<b>Linked ${def.name}s</b><br>Every other ${def.name} in reach adds +${Math.round(CONFIG.towerLinkBonus * 100)}% damage.`,
        houses: '<b>Housing</b><br>Room for this many creatures.',
        heals: `<b>Healing</b><br>Fighters within ${game.healRadius(b)} tiles slowly heal.`,
        power: `<b>Power</b><br>Powers buildings within ${game.supplyRadius(b)} tiles${def.relay ? ` and links to relays within ${def.relay.link}` : ''}. ${lines.length} power lines${cut ? `, <span class="warn">${cut} cut</span>; Diglings repair them` : ''}.`,
        unpowered: `<b>No power</b><br>Out of reach of the Ember Core and every Ember Brazier.${b.built ? ' It does nothing and slowly crumbles.' : ''}`,
        garrison: `<b>Empty seat</b><br>Select creatures and right-click this tower to man it, or select a War Pit and right-click this tower to send its recruits here. Unmanned towers deal ${Math.round(CONFIG.unmannedDamageMul * 100)}% damage.`,
      };
      return texts[id] ?? null;
    }
    if (kind === 'menu') {
      const s = Number(id);
      const what = ['Housing, farms, storage, power, the War Pit and research, plus walls.', 'Defences that shoot or slow heroes. Man them with creatures to make them strong.', 'Hidden on the floor; they strike heroes who step on them.'][s];
      return `<b>${TRAY_SECTIONS[s].title}</b> <kbd>${s + 1}</kbd><br>${what} Everything goes on the red floor, as far as your power reaches; Diglings build it.`;
    }
    if (kind === 'tool') {
      return `<b>Walls</b><br>${WALL_TEXT}<div class="cost">Fortify ${formatCost(CONFIG.fortifyCost, have)} · fill ${formatCost(CONFIG.fillCost, have)} per tile</div>`;
    }
    if (kind === 'b') {
      const def = BUILDINGS[id as BuildingKind];
      const lock = buildLock(game, id as BuildingKind);
      const power = def.relay ? ` · ${icon('power')} powers within ${def.relay.supply}, links within ${def.relay.link}` : '';
      const attack = def.attack
        ? `<br><span class="dim">Damage ${def.attack.damage} · Range ${def.attack.range} · ${attackTraits(def.attack).join(' · ')}</span>${def.branches ? `<br><span class="dim">Specialises into ${def.branches.map((br) => br.name).join(' or ')}</span>` : ''}`
        : '';
      return `<b>${def.name}</b><br>${BUILDING_TEXT[id as BuildingKind]}${attack}<div class="cost">${formatCost(def.cost, have)} · ${icon('time')} ${def.buildTime}s${power}</div>${lock ? `<div class="warn">${lock}</div>` : ''}`;
    }
    if (kind === 'br') {
      const b = this.input.selectedBuilding;
      const choice = this.selectedBranch(Number(id));
      if (!b || !choice) return null;
      const after = { ...BUILDINGS[b.kind].attack!, ...choice.attack };
      const lock = choice.era > game.era() ? `<div class="warn">Requires the ${ERA_NAMES[choice.era]}</div>` : b.level < 2 ? '<div class="warn">Upgrade it first</div>' : '';
      return `<b>${BRANCH_ICON[Number(id)]} ${choice.name}</b><br>${choice.text}<br><span class="dim">Damage ${after.damage} · Range ${after.range} · ${attackTraits(after).join(' · ')}</span><div class="cost">${formatCost(choice.cost, have)} · ${icon('time')} ${choice.time}s</div>${lock}`;
    }
    if (kind === 'u') {
      const s = UNIT_STATS[id as UnitKind];
      const era = UNIT_ERA[id as UnitKind] ?? 1;
      const b = this.input.selectedBuilding;
      const unlockedBy = b && !game.trainable(b).includes(id as UnitKind) ? BUILDINGS[b.kind].upgrades?.find((u) => u.trains?.includes(id as UnitKind)) : undefined;
      const lock = unlockedBy ? `<div class="warn">Requires the ${unlockedBy.name} upgrade</div>` : era > game.era() ? `<div class="warn">Requires the ${ERA_NAMES[era]}</div>` : '';
      const stats = s.damage > 0 ? `HP ${s.hp} · Dmg ${s.damage} · Armor ${s.armor}${s.range > 2 ? ' · ranged' : ''} · Pop ${s.pop}` : `HP ${s.hp} · Pop ${s.pop}`;
      return `<b>${s.name}</b><br>${UNIT_TEXT[id as UnitKind] ?? ''}<br><span class="dim">${stats}</span><div class="cost">${formatCost(s.cost, have)} · ${icon('time')} ${s.trainTime}s</div>${lock}`;
    }
    if (kind === 'up') {
      const up = this.selectedUpgrade();
      if (!up) return null;
      const lock = up.era > game.era() ? `<div class="warn">Requires the ${ERA_NAMES[up.era]}</div>` : '';
      const b = this.input.selectedBuilding!;
      const gains = [
        ...(BUILDINGS[b.kind].attack ? [`+${Math.round((CONFIG.upgradeDamageMul - 1) * 100)}% damage`, `+${CONFIG.upgradeRange} range`] : []),
        ...(up.trains ? [`trains ${up.trains.map((u) => UNIT_STATS[u].name + 's').join(' and ')}`] : []),
        ...(up.pop ? [`+${up.pop} housing`] : []),
        ...(up.healRadius ? [`+${up.healRadius} healing reach`] : []),
        ...(up.healMul ? [`+${Math.round((up.healMul - 1) * 100)}% healing`] : []),
        `+${Math.round((CONFIG.upgradeHpMul - 1) * 100)}% HP`,
      ];
      return `<b>Upgrade to ${up.name}</b><br>${gains.join(', ')}. It keeps working while it upgrades.<div class="cost">${formatCost(up.cost, have)} · ${icon('time')} ${up.time}s</div>${lock}`;
    }
    if (kind === 'move') return '<b>Move</b><br>Pick a new spot on the red floor. Free, but Diglings must rebuild it there; until then it does not work.';
    if (kind === 't') {
      const t = TECHS[id as TechId];
      const lock =
        t.era > game.era() ? `<div class="warn">Requires the ${ERA_NAMES[t.era]}</div>` : t.requires && !game.techs.has(t.requires) ? `<div class="warn">Requires ${TECHS[t.requires].name}</div>` : '';
      return `<b>${t.name}</b><br>${t.description}<div class="cost">${formatCost(t.cost, have)} · ${icon('time')} ${t.time}s</div>${lock}`;
    }
    return null;
  }

  private updateScout(game: Game, last: boolean): void {
    const w = game.waves!;
    this.el.scout.style.display = last || !this.scoutOpen ? 'none' : '';
    this.el.status.classList.toggle('open', !last && this.scoutOpen);
    if (last) return;
    const next = w.next;
    const heroes = next.groups.map((g) => `<div class="hero"><span class="ic">${UNIT_ICON[g.kind]}</span>${UNIT_STATS[g.kind].name} ×${g.count}</div>`).join('');
    const champ = next.champion && CHAMPIONS[next.champion];
    const banner = champ
      ? `<div class="champ"><small>${icon('champion')} CHAMPION</small><b>${UNIT_ICON[champ.kind]} ${champ.name}</b><span>${champ.trait}</span><span>Bounty: ${resIcon('souls')}<b>${CONFIG.championBounty} souls</b></span></div>`
      : '';
    const notable = HINT_PRIORITY.find((k) => next.groups.some((g) => g.kind === k));
    const hint = notable && COUNTER_HINT[notable] ? `<div class="counter">${icon('hint')} ${COUNTER_HINT[notable]}</div>` : '';
    setHtml(this.el.scoutBody, `${banner}<div class="heroes">${heroes}</div>${hint}`);
    setHtml(this.el.callNow, `Call now · ${resIcon('gold')}<b>+${w.callBonus(game)}</b>`);
  }

  private describeHover(game: Game): string {
    if (this.input.placing) {
      const name = BUILDINGS[this.input.placing].name;
      const verb = this.input.moving ? 'move the' : 'place the';
      return this.input.placementProblem ? `<span class="warn">${this.input.placementProblem}</span>` : `Click to ${verb} <b>${name}</b> · right-click to cancel`;
    }
    const { unit, building, tile } = this.input.hover;
    if (unit) {
      const name = unitName(unit);
      const hp = `HP ${Math.ceil(unit.hp)}/${unit.maxHp}`;
      if (unit.faction === 'hero') return `<b>${name}</b> · ${unit.champion ? `champion · ${CHAMPIONS[unit.champion].trait} · ` : 'hero · '}${hp} · ${unit.stance === 'aggressive' ? 'raiding' : 'guarding'}`;
      if (unit.kind === 'digling') {
        const cargo = RESOURCES.filter((r) => unit.cargo[r] > 0).map((r) => `${resIcon(r)}${Math.floor(unit.cargo[r])}`);
        return `<b>${name}</b> · ${hp} · ${unit.activity}${cargo.length ? ` · carrying ${cargo.join(' ')}` : ''}`;
      }
      return `<b>${name}</b> · ${hp} · ${unit.activity} · ${unit.stance}${unit.retreat ? ' · retreats when hurt' : ''}`;
    }
    if (building) {
      const def = BUILDINGS[building.kind];
      const state = building.built ? `HP ${Math.ceil(building.hp)}/${building.maxHp}` : `under construction (${Math.floor((100 * building.progress) / def.buildTime)}%)`;
      return `<b>${def.name}</b>${building.faction === 'hero' ? ' · heroes' : ''} · ${state}`;
    }
    if (tile < 0) return '';
    let text = TILE_NAME[game.grid.tiles[tile] as Tile];
    if (game.grid.marked[tile]) text += ' · marked for digging';
    return text;
  }
}
