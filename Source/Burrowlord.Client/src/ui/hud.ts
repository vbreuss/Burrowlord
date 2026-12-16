import { language, LANGUAGES, t, unitName, upgradeName, type Language } from '../i18n';
import type { AudioSettings } from '../audio/settings';
import type { GameRenderer } from '../render/renderer';
import { SPEEDS } from '../loop';
import { isCrowded } from '../sim/ai';
import { commandAim, commandOf, commandReady } from '../sim/commands';
import { BUILDINGS, CHAMPIONS, COMMAND, CONFIG, ERA_TECHS, leavesRuin, RESOURCE_ERA, SPELLS, TECHS, UNIT_ERA, UNIT_STATS } from '../sim/config';
import type { Game } from '../sim/game';
import { heroTraits, warningText, waveWarnings } from '../sim/counters';
import { chapterOf, CHAPTERS, hasGnasher, OBJECTIVES, type ObjectiveId } from '../sim/objectives';
import { nextTip, type NudgeId, type Tip, type TipsMode } from '../sim/tips';
import { coreLostByWave, deadliest, topKills } from '../sim/stats';
import { heroesSent, waveFor } from '../sim/waves';
import { DIFFICULTIES, RESOURCES, Tile, type Building, type Difficulty, type BuildingKind, type Cost, type GameEffect, type QueueItem, type RelicKind, type Resource, type SpellKind, type TechId, type Unit, type UnitKind, type WaveModifier } from '../sim/types';
import { bestScore, recordBest } from './best';
import { groupMessages, IdleTracker, missingResources, RateTracker, toastTtl, type Toast } from './feed';
import type { SaveInfo } from '../save-slot';
import { TwoStep } from './confirm';
import type { Input, SideTab } from './input';
import { Codex, CODEX_CHAPTERS, entryForPick, entryForTip, STEP_ENTRY } from './codex';
import { researchLock, ResearchTree } from './research';
import { gemCentre, gemsMarkup, hubMarkup, sweepPath } from './hub';
import { bannerState, bannerSvg } from './banner';
import { icon } from './icons';
import { GestureTracker } from './gestures';
import { fill, hpTone, wholeHp } from './health';
import { Minimap } from './minimap';
import { attackTraits, BUILDING_ICON, buildingName, buildingText, counterParts, formatCost, HINT_PRIORITY, housing, immunityMark, MODIFIER_COLORS, resIcon, SPELL_ICON, spellText, TECH_ICON, traitList, TRAIT_ICON, UNIT_ICON, UPGRADE_ICON, WALL_ICON } from './text';
import { CALL_KEY, CODEX_KEY, COMMAND_KEY, GRID, IDLE_KEY, kbd, keyLabel, MENU_KEYS, relabelKeys, MOVE_KEY, PAGE_KEY, RETREAT_KEY, SPEED_KEY, SPELL_KEYS, STANCE_KEYS, TARGET_KEY, WALL_KEY } from './keys';
import { buildingActions, cardCells, cardPages, confirmDemolish, MENU_CONFIRM, runAction, selectionKinds, trainsFighters, TRAY_SECTIONS, type BuildingAction } from './tools';

const ROMAN = ['', 'I', 'II', 'III', 'IV'];
/** localStorage key set once a player has finished the first-session goals, so later games skip them. */
export const GOALS_DONE_KEY = 'burrowlord.objectivesDone';
/** localStorage key set once the goals knob has been clicked; until then the side panel opens on load and the knob pulses. */
export const HUB_SEEN_KEY = 'burrowlord.hubSeen';
/** localStorage keys: the ids of the tips already shown, whether tips are switched off, and whether the "How it works" pages have been read. */
const TIPS_SEEN_KEY = 'burrowlord.tipsSeen';
const TIPS_OFF_KEY = 'burrowlord.tipsOff';
/** localStorage key: which tips to show; a player who switched tips off before there was a choice keeps them off. */
const TIPS_MODE_KEY = 'burrowlord.tipsMode';
const TIPS_MODES: TipsMode[] = ['all', 'new', 'off'];
const HOW_SEEN_KEY = 'burrowlord.howSeen';
/** Seconds of play after a tip is closed before the next may show, so they never pile up. */
const ADVICE_GAP = 30;
/** Seconds the finished goal list lingers before fading away. */
const GOALS_LINGER = 6;
/** Seconds without a job before a Digling counts as idle. */
const IDLE_AFTER = 3;
const TOAST_TTL = 8;
/** Seconds between rebuilds of the scout panel's wave breakdown: its HTML and wave warnings were the HUD's largest per-frame cost, and they change far slower than frames. */
const SCOUT_REFRESH = 0.1;
/** How much longer than a long-press a spell button must be held on a touch screen to empower the spell. */
const EMPOWER_HOLD_MS = 1000;

const crest = (section: number) => `[data-crest="${section}"]`;
const trayCard = (kind: BuildingKind) => `#tray [data-tip="b:${kind}"]`;

/** The HUD buttons to click, in order, to work on a goal; "Show me" rings the furthest one on screen, so the ring moves on as menus open. */
const GOAL_CLICKS: Partial<Record<ObjectiveId, (g: Game) => string[]>> = {
  burrow: () => [crest(0), trayCard('burrow')],
  gnasher: (g) => (hasGnasher(g) ? [] : ['#card [data-tip="u:gnasher"]']),
  tower: () => [crest(1), trayCard('bonetower')],
  wave: () => ['#status .ring'],
  spell: () => ['[data-spell="0"]'],
  economy: (g) => [crest(0), trayCard(g.buildings.some((b) => b.kind === 'farm' && !b.dead) ? 'quarry' : 'farm')],
  brazier: () => [crest(0), trayCard('relay')],
  hextower: () => [crest(1), trayCard('hextower')],
  call: () => ['#status .ring', '[data-el="callNow"]'],
  era: () => ['#card [data-tip^="t:era"]'],
};
/** Goals whose buttons are on the Core's card, which "Show me" opens; the Gnasher goal only until there is a Gnasher to send into a tower. */
const coreGoal = (id: ObjectiveId, g: Game) => id === 'era' || (id === 'gnasher' && !hasGnasher(g));

function formatTime(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

function modifierChip(m: WaveModifier): string {
  return `<span class="mod" data-tip="mod:${m}"><i class="ri" style="color:${MODIFIER_COLORS[m]}">${icon(m)}</i> ${t().modifiers[m].name}</span>`;
}

/** Rewriting unchanged markup every frame would replace the element under the pointer and swallow clicks. */
function setHtml(el: HTMLElement, html: string): void {
  if (el.dataset.html !== html) {
    el.dataset.html = html;
    el.innerHTML = html;
  }
}

function setAttr(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** A stored amount, in thousands from 10 000 on so that all six resources fit the bar on one line; rounded down so it never promises more than is there. */
function stock(n: number): string {
  return n >= 10000 ? `${Math.floor(n / 1000)}k` : String(Math.floor(n));
}

/** Restarts a one-shot CSS animation, which a class that is already set would not replay. */
function replay(el: Element, name: string): void {
  el.classList.remove(name);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(name);
}

/** A resource bar cap groove; soul while there is room and amber from 90% unless a tone is given. */
function setCap(el: HTMLElement, ratio: number, tone = ratio >= 0.9 ? 'amber' : 'soul'): void {
  setAttr(el, 'class', `cap ${tone}`);
  setAttr(el.firstElementChild!, 'style', `width:${Math.round(ratio * 100)}%`);
}

/** Top-bar tooltips open below their element, all others above it. */
const TOP_BAR = '#res, #status, #scout';
const TIP_GAP = 8;
const SIDE_COLUMN = '[data-knob="side"], [data-tab]';

function actionKey(a: BuildingAction): string {
  return a.type === 'unit' ? `u:${a.unit}` : a.type === 'branch' ? `br:${a.branch}` : a.type === 'advance' ? 'adv:' : a.type === 'mastery' ? 'ms:' : 'up:';
}

/** Matches the ring colour the tower model shows for each specialisation. */
const BRANCH_ICON = ['#ff5a4a', '#5aa0ff'].map((c) => `<i style="color:${c}">${icon('orb')}</i>`);

/** Sized for `sweepPath` around (19, 19), so card wells darken the same wedge as the spell gems. */
const SWEEP = '<svg class="sweep" viewBox="0 0 38 38"><path/></svg>';

function iconOf(a: BuildingAction | QueueItem): string {
  if (a.type === 'unit') return UNIT_ICON[a.unit];
  if (a.type === 'tech') return TECH_ICON[a.tech];
  if (a.type === 'branch') return BRANCH_ICON[a.branch];
  return UPGRADE_ICON;
}

/** Why a building cannot be built yet regardless of where it goes, or null. */
function buildLock(game: Game, kind: BuildingKind): string | null {
  const def = BUILDINGS[kind];
  if (def.era > game.era()) return t().hud.requiresEra(t().eras[def.era]);
  if (def.requires && !game.techs.has(def.requires)) return t().hud.requiresResearch(t().techs[def.requires].name);
  if (def.unlockWave && !game.waveSent(def.unlockWave)) return t().hud.unlocksWithWave(def.unlockWave);
  return null;
}

/** What the tower's crew lends it, in a few words each. */
function crewPerks(game: Game, b: Building): string[] {
  const p = t().hud.perks;
  const pct = (share: number) => +(share * 100).toFixed(1);
  const has = (kind: UnitKind) => b.garrison.some((u) => u.kind === kind);
  const [hp, repair, haste, range, heavy] = (['hp', 'repair', 'haste', 'range', 'heavy'] as const).map((perk) => game.crewPerk(b, perk));
  return [
    hp ? p.hp(pct(hp)) : '',
    repair ? p.repair(pct(repair)) : '',
    haste ? p.haste(pct(haste)) : '',
    has('shade') ? p.leap : '',
    range ? p.range(+range.toFixed(1)) : '',
    has('warlock') ? p.magic : '',
    has('horror') ? p.taunt : '',
    heavy ? p.heavy(CONFIG.fiendEvery, +(1 + heavy).toFixed(2)) : '',
    new Set(b.garrison.map((u) => u.kind)).size > 1 ? p.mixed(pct(CONFIG.mixedCrewMul)) : '',
  ].filter(Boolean);
}

function heroChip(kind: UnitKind): string {
  return `<span class="mod" data-tip="hero:${kind}">${UNIT_ICON[kind]} ${heroTraits(kind).map((tr) => TRAIT_ICON[tr]).join('')}</span>`;
}

const own = (b: Building) => b.faction === 'keeper';

/** The Ember Core's levels are the eras; any other building's are its upgrades plus its specialisation. */
function levels(game: Game, b: Building): { level: number; max: number } {
  if (b.kind === 'heart') return { level: game.era(), max: ERA_TECHS.length + 1 };
  const def = BUILDINGS[b.kind];
  return { level: b.level, max: 1 + (def.upgrades?.length ?? 0) + (def.branches ? 1 : 0) + (def.masteredBy ? 1 : 0) };
}

/** The damage and max HP, in percent, every rank up to `rank` adds together. */
function rankBonus(rank: number): { damage: number; hp: number } {
  return { damage: Math.round(rank * CONFIG.towerRankDamage * 100), hp: Math.round(CONFIG.towerRankHpAt.filter((r) => r <= rank).length * CONFIG.towerRankHp * 100) };
}

/** Every rank from the top down: what the earned ones gave, how much XP the others need, the next one filling like a bar, those the era cap holds back locked. */
function rankLadder(game: Game, b: Building): string {
  const tx = t().hud;
  const { rank, fill, cap } = bannerState(game, b);
  const rows = CONFIG.towerRankXp.map((xp, k) => {
    const r = k + 1;
    const gain = rankBonus(r);
    const step = { damage: gain.damage - rankBonus(r - 1).damage, hp: gain.hp - rankBonus(r - 1).hp };
    const cls = r <= rank ? (r === rank ? 'done cur' : 'done') : r > cap ? 'locked' : '';
    const bar = r === rank + 1 && fill > 0 ? `<i style="width:${Math.round(fill * 100)}%"></i>` : '';
    const right = r <= rank ? tx.rankBonus(step.damage, step.hp) : r > cap ? `${icon('lock')} ${tx.chips.rankNextEra}` : tx.rankMax(xp);
    return `<div class="${cls}">${bar}<span>${t().towerRanks[r]}</span><span>${right}</span></div>`;
  });
  return `<div class="ladder">${rows.reverse().join('')}</div>`;
}

export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly trayCards = new Map<BuildingKind, HTMLElement>();
  private readonly minimap: Minimap;
  private readonly rates = new RateTracker();
  private readonly idleTracker = new IdleTracker();
  private idle: Unit[] = [];
  private idleCursor = 0;
  private toasts: Toast[] = [];
  private game!: Game;
  private cardFor = -1;
  private goalsKey = '';
  private tipsSeen = new Set<string>(JSON.parse(localStorage.getItem(TIPS_SEEN_KEY) ?? '[]') as string[]);
  private tipsMode = (localStorage.getItem(TIPS_MODE_KEY) as TipsMode | null) ?? (localStorage.getItem(TIPS_OFF_KEY) === '1' ? 'off' : 'all');
  /** The tip on show, the game it is for, and when in that game the last one was closed. */
  private advice: Tip | null = null;
  private adviceGame: Game | null = null;
  private adviceClosedAt = -Infinity;
  private adviceKey = '';
  /** The whole second of play the tips were last looked through: finding a spot on terrain is too costly for every frame. */
  private adviceCheckedAt = -1;
  /** The "How it works" page on show over the start screen, or null; Begin opens the pages until they have been read once. */
  private howPage: number | null = null;
  /** Whether the run starts once the pages are done: true when Begin opened them, false when the start screen's link did. */
  private howThenPlay = false;
  /** Whether the camera is framed for the start screen, with the Core to the right of its column. */
  private framedForStart = false;
  private howKey = '';
  private goalsDoneAt = -1;
  /** Whether the goal card is folded down to its current step. */
  private goalFolded = false;
  /** The goal whose buttons "Show me" is ringing, if any. */
  private beaconFor: number | null = null;
  private readonly codex: Codex;
  private readonly tree: ResearchTree;
  /** The Grimoire page about what the pointer rests on, which F1 opens. */
  private hoverEntry: string | null = null;
  /** Point & ask: the next click anywhere looks up what it lands on instead of acting on it. */
  private asking = false;
  /** The pointer whose press answered point & ask, so its release does not act on the map either. */
  private askPointer: number | null = null;
  private controlsMode: 'keys' | 'touch' = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
  private readonly onAskDown = (e: PointerEvent) => {
    if (!this.asking || (e.target as Element).closest('#asking')) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    this.asking = false;
    this.swallowClick = true;
    this.askPointer = e.pointerId;
    const target = e.target as Element;
    const tip = this.root.contains(target) ? target.closest<HTMLElement | SVGElement>('[data-tip]')?.dataset.tip : undefined;
    const id = tip ? entryForTip(tip, this.game, this.input.selectedBuilding) : target === this.renderer.canvas ? entryForPick(this.renderer.pick(e.clientX, e.clientY), this.game) : null;
    if (id) this.openCodex(id);
  };
  private readonly onAskUp = (e: PointerEvent) => {
    if (e.pointerId !== this.askPointer) return;
    this.askPointer = null;
    e.stopImmediatePropagation();
  };
  private hubSeen = localStorage.getItem(HUB_SEEN_KEY) === '1';
  private paused = false;
  /** Upgrade level and next era the card was built for: either changes its upgrade button. */
  private cardLevel = '';
  private queueKey = '';
  /** What the pointer rests on in the HUD: "b:kind", "u:kind", "t:tech", "tool:x" or "r:resource". */
  private tip: string | null = null;
  /** The element the tooltip is anchored to; null for the map, where it follows the pointer. */
  private tipAnchor: Element | null = null;
  /** A goals knob or tab just clicked: its tip stays hidden until the pointer leaves it, so it does not cover the panel that opened. */
  private tipMuted: Element | null = null;
  /** The slots the spell gems were last drawn for, so they are drawn anew only when a slot opens or a spell is swapped. */
  private gemsKey = '';
  private readonly crestButtons: SVGGElement[] = [];
  private readonly speedButtons: HTMLElement[] = [];
  private linkCopiedAt = -Infinity;
  /** When the pause menu last saved, in ms of real time, and whether the browser stored it. */
  private savedAt = { at: -Infinity, ok: true };
  /** The open saves panel: saving or loading, and the screen it was opened from, which it closes with. */
  private savesView: { view: 'save' | 'load'; from: 'menu' | 'start' | 'over' } | null = null;
  /** The saves the panel lists, in the order shown, so a click on a row finds its save. */
  private savesShown: SaveInfo[] = [];
  private readonly savesArm = new TwoStep<string>(MENU_CONFIRM);
  private readonly onSavesKey = (e: KeyboardEvent) => {
    if (e.code === 'Escape' && this.asking) {
      e.stopPropagation();
      this.asking = false;
      return;
    }
    if (!this.savesView || e.code !== 'Escape') return;
    e.stopPropagation();
    this.closeSaves();
  };
  private resultCopiedAt = -Infinity;
  /** The best score as it stood before this run, recorded once when the run ends. */
  private result: { game: Game; previous: number | null; best: number } | null = null;
  private scoutOpen = false;
  /** The pointer rests on the wave in the status bar, or has moved on from it into the bar or the scout panel. */
  private scoutHover = false;
  /** When the scout panel's wave breakdown was last rebuilt, in seconds of real time. */
  private scoutBuiltAt = -Infinity;
  /** The refused action the resource bar last flashed for. */
  private refused: Game['shortage'] = null;
  /** This map's best score from earlier runs, until this run beats it; null once beaten or if there is none. */
  private bestBefore: number | null = null;
  private readonly menuArm = new TwoStep<string>(MENU_CONFIRM);
  /** Code of the hotkey of the card slot under the pointer, so its tooltip can name it. */
  private tipKey: string | null = null;
  /** Holds every element of the HUD, so a language change can drop it and build a new one. */
  private readonly root = document.createElement('div');
  private readonly touches = new GestureTracker();
  /** The HUD element with a tooltip that a finger rests on. */
  private held: HTMLElement | SVGElement | null = null;
  /** Whether the finger has rested long enough to show the held element's tooltip beside it. */
  private heldTip = false;
  /** When a held spell button empowers its spell, or null. */
  private empowerAt: number | null = null;
  /** A long-press already did its job, so the click the browser sends on lifting must not also press the button. */
  private swallowClick = false;

  constructor(
    parent: HTMLElement,
    private readonly input: Input,
    private readonly renderer: GameRenderer,
    getGame: () => Game,
    private readonly actions: {
      newGame: (seed?: number, difficulty?: Difficulty) => void;
      setDifficulty: (difficulty: Difficulty) => void;
      /** Whether new runs start with the goals; the waiting run is made afresh to match. */
      setGuided: (guided: boolean) => void;
      togglePause: () => void;
      setSpeed: (speed: number) => void;
      toggleMusic: () => void;
      toggleSfx: () => void;
      setVolume: (bus: 'music' | 'sfx', volume: number) => void;
      setLanguage: (lang: Language) => void;
      cycleUiScale: () => void;
      /** The saved run the intro card can offer to continue, if any. */
      savedRun: () => { seed: number; wave: number; difficulty: Difficulty } | null;
      continueRun: () => void;
      /** The wave and game time a save made now goes back to. */
      savePoint: () => { wave: number; time: number; seed: number };
      /** Saves under the name, replacing a save of that name; false if the browser refused it. */
      saveGame: (name: string) => boolean;
      listSaves: () => SaveInfo[];
      loadGame: (name: string) => void;
      deleteSave: (name: string) => void;
    },
  ) {
    const root = this.root;
    const tx = t().hud;
    root.id = 'hud';
    parent.appendChild(root);
    root.insertAdjacentHTML(
      'beforeend',
      `<div id="res" class="stone" data-el="res">
        ${RESOURCES.map((r) => `${r === 'iron' ? '<span class="sep"></span>' : ''}<span class="seg" data-res="${r}" data-tip="r:${r}">${resIcon(r)}<b data-el="res-${r}"></b><span class="rate" data-el="rate-${r}"><i class="up" data-el="up-${r}"></i><i class="dn" data-el="dn-${r}"></i></span></span>`).join('')}
        <span class="sep"></span>
        <span class="seg" data-tip="r:core" data-el="corePill">${icon('core')}<b data-el="core"></b><span class="cap" data-el="coreCap"><i></i></span><span class="badge" data-el="shards"></span></span>
        <span class="seg" data-tip="r:pop">${icon('pop')}<b data-el="pop"></b><span class="cap" data-el="popCap"><i></i></span></span>
        <span class="round tiny idle" data-tip="r:idle" data-el="idle">${icon('idle')}<span class="badge" data-el="idleCount"></span></span>
        <span class="alert" data-tip="r:power" data-el="power"></span>
        <span class="seg" data-tip="r:relics" data-el="relicsPill">${icon('relic')}<b data-el="relics"></b></span>
        <span class="seg" data-tip="r:streak" data-el="streakPill">${icon('champion')}<b data-el="streak"></b></span>
        <div id="cost" class="stone" data-el="cost"></div>
      </div>
      <div id="status" class="stone" data-el="status">
        <button class="ctl" data-el="pause" data-tip="ctl:pause"></button>
        ${SPEEDS.map((s) => `<button class="ctl" data-speed="${s}" data-tip="ctl:speed">${s}×</button>`).join('')}
        <span class="bar-sep"></span>
        <span class="level" data-el="level"></span><span class="score" data-tip="r:score" data-el="scoreBox">${icon('score')}<b data-el="score"></b></span>
        <span class="raid"><span data-el="raid"></span><span class="ring" data-el="ring">${icon('wave')}<b data-el="waveNo"></b><i class="hand" data-el="waveHand"></i></span></span>
      </div>
      <div id="scout" class="stone" data-el="scout">
        <div class="hd"><span data-el="scoutWave"></span><span data-el="scoutTime"></span></div>
        <div data-el="scoutBody"></div>
        <div class="counter" data-el="scoutWhen"></div>
        <div class="groove thin"><i data-el="scoutFill"></i></div>
        <button class="btn primary call" data-el="callNow" data-tip="r:call"></button>
      </div>
      <div id="leftcol"><div id="goal" class="stone" data-el="goal"></div><div id="advice" class="stone" data-el="advice"></div></div>
      <div id="beacon" data-el="beacon"></div>
      <div id="asking" class="stone" data-el="asking">${icon('hint')} ${tx.guide.pointHint}</div>
      <div id="toasts" data-el="toasts"></div>
      <div id="wave-banner" data-el="waveBanner"></div>
      <div id="card" class="plaque" data-el="card"></div>
      <div id="stack" data-el="stack"><div class="bar stone">
        <div id="hand" data-el="hand"></div>
        <div id="selection" data-el="selection">
          <span class="groups" data-el="selGroups"></span>
          <span class="kinds" data-el="selKinds"></span>
          <span class="sep"></span>
          <button class="btn" data-el="selAggressive">${icon('damage')}${tx.attack}${kbd(STANCE_KEYS.aggressive)}</button>
          <button class="btn" data-el="selGuard">${icon('shield')}${tx.guardHere}${kbd(STANCE_KEYS.guard)}</button>
          <button class="btn" data-el="selRetreat">${icon('flee')}${tx.retreatWhenHurt}${kbd(RETREAT_KEY)}</button>
        </div>
      </div></div>
      <div id="hub" data-el="hub">
        <div id="side" class="stone" data-el="side">
          <h4 data-el="sideTitle"></h4>
          <div class="ask" data-el="ask">
            <p class="lead">${tx.guide.askLead}</p>
            <input type="search" class="search" data-el="askSearch" placeholder="${tx.guide.search}">
            <div class="results" data-el="askResults"></div>
            <div class="row"><button class="btn primary" data-el="askPoint">${icon('hint')} ${tx.guide.point}</button><button class="btn" data-el="askBook">${icon('journal')} ${tx.guide.openBook} ${kbd(CODEX_KEY)}</button></div>
            <div class="chapters">${CODEX_CHAPTERS.map((c) => `<a data-entry="${c}">${tx.codex.chapters[c]}</a>`).join('')}</div>
            <button class="btn" data-el="showGoals">${tx.showGoals}</button>
          </div>
          <div data-el="controls">
            <div class="modes"><button class="btn" data-mode="keys">${tx.guide.keyboard}</button><button class="btn" data-mode="touch">${tx.guide.touch}</button></div>
            <div class="keys" data-el="keysList">${tx.controls.map((group) => `<h5>${group.title}</h5>${group.rows.map(([key, what]) => `<b>${key}</b><span>${what}</span>`).join('')}`).join('')}</div>
            <div class="keys" data-el="touchList">${tx.touchHelp.map(([gesture, what]) => `<b>${gesture}</b><span>${what}</span>`).join('')}</div>
          </div>
        </div>
        <div id="tray" class="stone" data-el="tray"></div>
        <div id="grimoire" class="stone" data-el="grimoire"></div>
        ${hubMarkup(
          [
            ...TRAY_SECTIONS.map((section, s) => ({ tip: `menu:${s}`, icon: section.icon, key: MENU_KEYS[s], attr: `data-crest="${s}"` })),
            { tip: 'tool:wall', icon: WALL_ICON, key: WALL_KEY, attr: 'data-crest="wall"' },
          ],
          { side: 'hub:side', menu: 'hub:menu', ask: 'hub:ask', controls: 'hub:controls' },
        )}
      </div>
      <div id="menu-backdrop" data-el="menuBackdrop"><div id="menu" class="stone" data-el="menu"><h4>${tx.paused}</h4><button class="btn primary wide" data-el="resume">${tx.resume} <kbd>Esc</kbd></button><h5>${tx.audio}</h5><button class="mute" data-el="menuMusic"></button><input type="range" min="0" max="100" step="5" data-el="musicVolume" aria-label="${tx.musicVolume}" title="${tx.musicVolume}"><button class="mute" data-el="menuSfx"></button><input type="range" min="0" max="100" step="5" data-el="sfxVolume" aria-label="${tx.soundVolume}" title="${tx.soundVolume}"><h5>${tx.display}</h5><span>${tx.language}</span><button class="btn" data-el="menuLanguage">‹ ${LANGUAGES[language()]} ›</button><span>${tx.uiScale}</span><button class="btn" data-el="menuScale"></button><span>${tx.tips}</span><button class="btn" data-el="menuTips"></button><span data-el="menuSeed" title="${tx.seedTitle}"></span><button class="btn" data-el="seed" title="${tx.seedTitle}"></button><hr><div class="pair"><button class="btn" data-el="saveGame">${tx.saveGame}</button><button class="btn" data-el="loadGame">${tx.loadGame}</button></div><div class="pair"><button class="btn" data-el="restartMap">${tx.restart}</button><button class="btn" data-el="menuNewMap">${tx.newMap}</button></div><button class="btn danger wide" data-el="quit">${tx.quit}</button><span class="credits" data-tip="credits:">${tx.credits}</span></div></div>
      <div id="overlay" data-el="overlay"><div class="stone card lost"><h2 data-el="overlayTitle"></h2><p data-el="overlayText"></p><div class="stats" data-el="overlayStats"></div><div class="best" data-el="overlayBest"></div><div class="report" data-el="overlayReport"></div><label class="share" data-el="share">${tx.report.copyManually}<input readonly data-el="shareText"></label><div class="row"><button class="btn primary" data-el="overLoad">${tx.loadGame}</button><button class="btn primary" data-el="retry">${tx.restart}</button><button class="btn" data-el="newMap">${tx.newMap}</button><button class="btn" data-el="copyResult"></button></div></div></div>
      <div id="tip" class="stone" data-el="tip"></div>
      <div id="intro" data-el="intro">
        <div class="start" data-el="start">
          <h1>Burrowlord</h1>
          <p class="lead">${tx.introGoal}</p>
          <div class="saved" data-el="savedRun"><button class="btn primary big" data-el="continueRun">${tx.continueRun} <kbd>Enter</kbd></button><span class="meta" data-el="savedMeta"></span></div>
          <div class="saved" data-el="savesRow"><button class="btn" data-el="startLoad">${tx.loadGame}</button><span class="meta" data-el="savesCount"></span></div>
          <p class="or" data-el="orNew">${tx.orNewRun}</p>
          <div class="gates">${DIFFICULTIES.map((d) => `<button class="gate ${d}" data-level="${d}">${tx.difficulties[d].name}</button>`).join('')}</div>
          <p class="level-text" data-el="levelText"></p>
          <div class="guided"><button class="btn" data-guided="1">${tx.guidedRun}</button><button class="btn" data-guided="0">${tx.freeRun}</button></div>
          <p class="guided-text" data-el="guidedText"></p>
          <div><button class="btn" data-el="begin"></button></div>
        </div>
        <div class="start-foot" data-el="startFoot"><button class="music" data-el="introMusic"></button><span class="langs">${(Object.keys(LANGUAGES) as Language[]).map((l) => `<button class="${l === language() ? 'on' : ''}" data-lang="${l}">${LANGUAGES[l]}</button>`).join('')}</span><button data-el="howOpen">${tx.howTitle}</button></div>
        <div class="stone card how" data-el="how"></div>
      </div>
      <div id="paused" data-el="paused"><span class="stone" data-el="pausedChip">${tx.paused} · <kbd>Space</kbd></span></div>
      <div id="saves" data-el="saves"><div class="stone card" data-el="savesCard"><h2 data-el="savesTitle"></h2><p class="hint" data-el="savesHint"></p><label class="field" data-el="saveField">${tx.saveName}<input maxlength="60" data-el="saveName"></label><div class="row"><button class="btn primary" data-el="saveConfirm"></button><button class="btn" data-el="savesBack">${tx.back} <kbd>Esc</kbd></button></div><p class="sub" data-el="savesSub">${tx.overwriteSub}</p><ul data-el="savesList"></ul><p class="hint" data-el="savesEmpty">${tx.noSaves}</p></div></div>`,
    );
    this.codex = new Codex({ game: getGame, tipsSeen: () => this.tipsSeen, close: () => (this.input.codexOpen = false) });
    root.appendChild(this.codex.el);
    this.tree = new ResearchTree({ game: getGame, close: () => (this.input.treeOpen = false) });
    root.appendChild(this.tree.el);
    this.input.treeKey = (code) => this.tree.key(code);
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((e) => (this.el[e.dataset.el!] = e));
    // The help texts were written before the keyboard layout was known.
    relabelKeys(root);
    this.minimap = new Minimap(this.el.mapframe, renderer, getGame);

    this.el.hub.querySelectorAll<SVGGElement>('[data-crest]').forEach((b) => {
      const crest = b.dataset.crest!;
      b.addEventListener('click', () => (crest === 'wall' ? this.input.chooseTool('wall') : this.input.toggleTray(Number(crest))));
      this.crestButtons.push(b);
    });
    const gem = (e: Event) => (e.target as Element).closest<SVGGElement>('[data-spell]');
    this.el.gems.addEventListener('click', (e) => {
      const b = gem(e);
      if (b) this.input.clickSlot(Number(b.dataset.spell));
    });
    this.el.gems.addEventListener('contextmenu', (e) => {
      const kind = getGame().loadout()[Number(gem(e)?.dataset.spell)];
      // A held finger also raises a context menu; touch empowers through the longer hold instead.
      if (kind && !this.held) getGame().empowerSpell(kind);
    });
    const pick = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-pick]')?.dataset.pick as SpellKind | undefined;
    this.el.grimoire.addEventListener('click', (e) => {
      const kind = pick(e);
      if (kind) this.input.pickSpell(kind);
    });
    this.el.grimoire.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const kind = pick(e);
      if (kind) getGame().empowerSpell(kind);
    });
    this.el.hub.addEventListener('contextmenu', (e) => e.preventDefault());
    this.el.sideKnob.addEventListener('click', () => {
      localStorage.setItem(HUB_SEEN_KEY, '1');
      this.hubSeen = true;
      this.input.toggleGuide();
    });
    this.el.sideTabs.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => this.input.showSide(b.dataset.tab as SideTab)));
    this.input.openCodex = () => this.openCodex(this.hoverEntry ?? undefined);
    window.addEventListener('pointerdown', this.onAskDown, true);
    window.addEventListener('pointerup', this.onAskUp, true);
    this.el.askSearch.addEventListener('input', () => this.renderAsk((this.el.askSearch as HTMLInputElement).value));
    this.el.side.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const entry = target.closest<HTMLElement>('[data-entry]')?.dataset.entry;
      if (entry) return this.openCodex(entry);
      const mode = target.closest<HTMLElement>('[data-mode]')?.dataset.mode;
      if (mode) this.controlsMode = mode as 'keys' | 'touch';
    });
    this.el.askPoint.addEventListener('click', () => {
      this.asking = true;
      this.input.side = null;
    });
    this.el.askBook.addEventListener('click', () => this.openCodex());
    this.el.menuKnob.addEventListener('click', () => this.input.toggleMenu());
    this.el.status.querySelectorAll<HTMLElement>('[data-speed]').forEach((b) => {
      b.addEventListener('click', () => this.actions.setSpeed(Number(b.dataset.speed)));
      this.speedButtons.push(b);
    });
    this.el.pause.addEventListener('click', () => this.actions.togglePause());

    TRAY_SECTIONS.forEach((section, s) => {
      this.el.tray.insertAdjacentHTML('beforeend', `<div class="tsec" data-section="${s}"><h5>${t().traySections[s]}</h5><div class="trow"></div></div>`);
      const row = this.el.tray.lastElementChild!.querySelector<HTMLElement>('.trow')!;
      section.items.forEach((item, k) => {
        const card = document.createElement('div');
        card.className = 'bcard';
        card.dataset.tip = `b:${item}`;
        card.innerHTML = `${kbd(GRID[k])}<div class="ic">${BUILDING_ICON[item]}</div><div class="nm">${t().buildings[item].name}</div><div class="ct"></div>`;
        card.addEventListener('click', () => this.input.startPlacing(item));
        this.trayCards.set(item, card);
        row.appendChild(card);
      });
    });

    this.el.callNow.addEventListener('click', () => getGame().waves?.callEarly(getGame()));
    this.el.status.addEventListener('click', (e) => {
      if (!(e.target as Element).closest('.ctl')) this.scoutOpen = !this.scoutOpen;
    });
    root.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const target = e.target as Element;
      if (target.closest('#status .raid')) this.scoutHover = true;
      else if (!target.closest('#status, #scout')) this.scoutHover = false;
    });
    // Touch shows tooltips only on a long-press, so a tap does not flash one.
    root.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const target = (e.target as Element).closest<HTMLElement | SVGElement>('[data-tip]');
      if (target === this.tipMuted) return;
      this.tipMuted = null;
      this.tip = target?.dataset.tip ?? null;
      this.tipKey = target?.dataset.key ?? null;
      this.tipAnchor = target;
    });
    root.addEventListener('pointerout', (e) => {
      if (this.tipMuted && !this.tipMuted.contains(e.relatedTarget as Node | null)) this.tipMuted = null;
      if (e.pointerType !== 'touch' && !root.contains(e.relatedTarget as Node | null)) {
        this.tip = this.tipKey = this.tipAnchor = null;
        this.scoutHover = false;
      }
    });
    root.addEventListener('pointerdown', (e) => {
      this.swallowClick = false;
      const column = (e.target as Element).closest<HTMLElement | SVGElement>(SIDE_COLUMN);
      if (column) {
        this.tipMuted = column;
        this.tip = this.tipKey = this.tipAnchor = null;
      }
      if (e.pointerType !== 'touch') return;
      this.releaseHeld();
      this.held = (e.target as Element).closest<HTMLElement | SVGElement>('[data-tip]');
      this.touches.down(e.pointerId, e.clientX, e.clientY, performance.now());
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' && this.touches.move(e.pointerId, e.clientX, e.clientY).some((g) => g.type === 'dragStart')) this.releaseHeld();
    });
    for (const type of ['pointerup', 'pointercancel'] as const)
      window.addEventListener(type, (e) => {
        if (e.pointerType !== 'touch') return;
        this.touches.cancel(e.pointerId);
        this.releaseHeld();
      });
    root.addEventListener(
      'click',
      (e) => {
        const game = getGame();
        const last = this.beaconFor === game.objective ? GOAL_CLICKS[OBJECTIVES[game.objective].id]?.(game).at(-1) : undefined;
        if (last && (e.target as Element).closest(last)) this.beaconFor = null;
        if (!this.swallowClick) return;
        this.swallowClick = false;
        e.stopPropagation();
        e.preventDefault();
      },
      true,
    );
    this.el.card.addEventListener('click', (e) => this.onCardClick(e));
    this.el.retry.addEventListener('click', () => this.actions.newGame(getGame().seed, getGame().level()));
    this.el.newMap.addEventListener('click', () => this.actions.newGame());
    this.el.copyResult.addEventListener('click', () => {
      const game = getGame();
      const url = new URL(location.href);
      url.searchParams.set('seed', String(game.seed));
      const text = t().hud.report.share(game.seed, t().hud.difficulties[game.level()].name, game.score(), game.waves?.cleared(game) ?? 0, url.href);
      const copied = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'));
      copied.then(
        () => (this.resultCopiedAt = performance.now()),
        () => {
          const box = this.el.shareText as HTMLInputElement;
          box.value = text;
          this.el.share.style.display = 'flex';
          box.select();
        },
      );
    });
    this.el.resume.addEventListener('click', () => (this.input.menuOpen = false));
    this.el.menuBackdrop.addEventListener('click', (e) => {
      if (e.target === this.el.menuBackdrop) this.input.menuOpen = false;
    });
    this.el.begin.addEventListener('click', () => this.begin());
    this.el.intro.querySelectorAll<HTMLElement>('[data-level]').forEach((b) => b.addEventListener('click', () => this.actions.setDifficulty(b.dataset.level as Difficulty)));
    this.el.intro.querySelectorAll<HTMLElement>('[data-guided]').forEach((b) => b.addEventListener('click', () => this.actions.setGuided(b.dataset.guided === '1')));
    this.el.introMusic.addEventListener('click', () => this.actions.toggleMusic());
    this.el.continueRun.addEventListener('click', () => this.actions.continueRun());
    this.el.intro.querySelectorAll<HTMLElement>('[data-lang]').forEach((b) => b.addEventListener('click', () => this.actions.setLanguage(b.dataset.lang as Language)));
    this.el.menuMusic.addEventListener('click', () => this.actions.toggleMusic());
    this.el.menuSfx.addEventListener('click', () => this.actions.toggleSfx());
    this.el.musicVolume.addEventListener('input', () => this.actions.setVolume('music', Number((this.el.musicVolume as HTMLInputElement).value) / 100));
    this.el.sfxVolume.addEventListener('input', () => this.actions.setVolume('sfx', Number((this.el.sfxVolume as HTMLInputElement).value) / 100));
    this.el.menuScale.addEventListener('click', () => this.actions.cycleUiScale());
    this.el.menuTips.addEventListener('click', () => {
      this.tipsMode = TIPS_MODES[(TIPS_MODES.indexOf(this.tipsMode) + 1) % TIPS_MODES.length];
      localStorage.setItem(TIPS_MODE_KEY, this.tipsMode);
    });
    this.el.advice.addEventListener('click', (e) => {
      const action = (e.target as HTMLElement).closest<HTMLElement>('[data-advice]')?.dataset.advice;
      const game = getGame();
      if (!this.advice || !action) return;
      const spot = this.advice.focus(game);
      if (action === 'show' && spot) return this.renderer.focus(spot.x, spot.y);
      this.tipsSeen.add(this.advice.id);
      localStorage.setItem(TIPS_SEEN_KEY, JSON.stringify([...this.tipsSeen]));
      this.advice = null;
      this.adviceClosedAt = game.time;
    });
    this.el.how.addEventListener('click', (e) => {
      const step = (e.target as HTMLElement).closest<HTMLElement>('[data-how]')?.dataset.how;
      if (step) this.turnHow(step === 'skip' ? Infinity : step === 'back' ? -1 : 1);
    });
    this.el.howOpen.addEventListener('click', () => {
      this.howPage = 0;
      this.howThenPlay = false;
    });
    this.el.menuLanguage.addEventListener('click', () => {
      const langs = Object.keys(LANGUAGES) as Language[];
      this.actions.setLanguage(langs[(langs.indexOf(language()) + 1) % langs.length]);
    });
    this.el.showGoals.addEventListener('click', () => getGame().showObjectives());
    this.el.goal.addEventListener('click', (e) => {
      const action = (e.target as HTMLElement).closest<HTMLElement>('[data-goal]')?.dataset.goal;
      const game = getGame();
      const goal = OBJECTIVES[game.objective];
      if (action === 'fold') this.goalFolded = !this.goalFolded;
      if (!goal) return;
      if (action === 'show') {
        const spot = goal.focus(game);
        if (spot) this.renderer.focus(spot.x, spot.y);
        if (coreGoal(goal.id, game)) {
          this.input.selection.clear();
          this.input.selectedBuildingId = game.heart.id;
        }
        this.beaconFor = game.objective;
      }
      if (action === 'more') this.openCodex(STEP_ENTRY[goal.id]);
    });
    const confirmed = (name: string, run: () => void) =>
      this.el[name].addEventListener('click', () => {
        if (this.menuArm.press(name, performance.now() / 1000)) run();
      });
    this.el.saveGame.addEventListener('click', () => this.openSaves('save', 'menu'));
    this.el.loadGame.addEventListener('click', () => this.openSaves('load', 'menu'));
    this.el.startLoad.addEventListener('click', () => this.openSaves('load', 'start'));
    this.el.overLoad.addEventListener('click', () => this.openSaves('load', 'over'));
    this.el.savesBack.addEventListener('click', () => this.closeSaves());
    this.el.saveConfirm.addEventListener('click', () => this.commitSave());
    this.el.saveName.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') this.commitSave();
    });
    this.el.savesList.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      const save = this.savesShown[Number(target.closest<HTMLElement>('[data-i]')?.dataset.i)];
      if (!act || !save) return;
      const now = performance.now() / 1000;
      if (act === 'pick') (this.el.saveName as HTMLInputElement).value = save.name;
      else if (act === 'delete') {
        if (this.savesArm.press(`delete:${save.name}`, now)) this.actions.deleteSave(save.name);
      } else if (act === 'load' && (this.savesView?.from !== 'menu' || this.savesArm.press(`load:${save.name}`, now))) {
        this.closeSaves();
        this.actions.loadGame(save.name);
      }
    });
    window.addEventListener('keydown', this.onSavesKey, true);
    confirmed('restartMap', () => this.actions.newGame(getGame().seed, getGame().level()));
    confirmed('menuNewMap', () => this.actions.newGame());
    confirmed('quit', () => {
      this.input.menuOpen = false;
      getGame().abandon();
    });
    const copyLink = () => {
      const game = getGame();
      const copied = navigator.clipboard?.writeText(location.href) ?? Promise.reject(new Error('no clipboard'));
      copied.then(
        () => (this.linkCopiedAt = performance.now()),
        () => game.log(t().log.linkFailed(game.seed, location.href)),
      );
    };
    this.el.seed.addEventListener('click', copyLink);
    this.el.corePill.addEventListener('click', () => {
      const game = getGame();
      const c = game.center(game.heart);
      this.renderer.focus(c.x, c.y);
    });
    this.input.cycleIdle = () => {
      if (!this.idle.length) return;
      const u = this.idle[this.idleCursor++ % this.idle.length];
      this.renderer.focus(u.x, u.y);
    };
    this.el.idle.addEventListener('click', () => this.input.cycleIdle());
    this.el.toasts.addEventListener('click', (e) => {
      const at = this.toasts[Number((e.target as HTMLElement).closest<HTMLElement>('.toast')?.dataset.toast)]?.at;
      if (at) this.renderer.focus(at.x, at.y);
    });
    this.el.selAggressive.addEventListener('click', () => this.input.setStance('aggressive'));
    this.el.selGuard.addEventListener('click', () => this.input.setStance('guard'));
    this.el.selRetreat.addEventListener('click', () => this.input.toggleRetreat());
    this.el.selKinds.addEventListener('click', (e) => {
      const kind = (e.target as Element).closest<HTMLElement>('[data-kind]')?.dataset.kind;
      if (kind) this.input.selectKind(kind as UnitKind);
    });
  }

  /** Moves through the "How it works" pages; past the last one, or on skipping, they count as read and the intro card returns. */
  private turnHow(step: number): void {
    const page = Math.max(0, (this.howPage ?? 0) + step);
    if (page < t().hud.how.length) {
      this.howPage = page;
      return;
    }
    this.howPage = null;
    localStorage.setItem(HOW_SEEN_KEY, '1');
    if (this.howThenPlay) this.input.introOpen = false;
  }

  /** The start screen: a saved run to continue, the difficulty gates for a new one, music and language; or the "How it works" pages over it. */
  private updateStart(game: Game, audio: AudioSettings): void {
    const tx = t().hud;
    const how = this.howPage !== null;
    this.el.intro.classList.toggle('how-open', how);
    this.el.how.style.display = how ? '' : 'none';
    this.el.start.style.display = how ? 'none' : '';
    this.el.startFoot.style.display = how ? 'none' : '';
    if (how) {
      this.input.introPrimary = () => this.turnHow(1);
      this.renderHow();
      return;
    }
    const saved = this.actions.savedRun();
    this.el.savedRun.style.display = saved ? '' : 'none';
    this.el.start.classList.toggle('has-saved', !!saved);
    this.el.orNew.style.display = saved ? '' : 'none';
    if (saved) setText(this.el.savedMeta, tx.savedRun(saved.seed, Math.max(1, saved.wave), tx.difficulties[saved.difficulty].name));
    const level = game.level();
    this.el.intro.querySelectorAll<HTMLElement>('[data-level]').forEach((b) => {
      b.classList.toggle('on', b.dataset.level === level);
      setAttr(b, 'aria-pressed', String(b.dataset.level === level));
    });
    setText(this.el.levelText, tx.difficulties[level].text);
    const guided = game.objective >= 0;
    this.el.intro.querySelectorAll<HTMLElement>('[data-guided]').forEach((b) => {
      b.classList.toggle('on', (b.dataset.guided === '1') === guided);
      setAttr(b, 'aria-pressed', String((b.dataset.guided === '1') === guided));
    });
    setHtml(this.el.guidedText, guided ? tx.guidedText : tx.freeText);
    this.el.begin.classList.toggle('primary', !saved);
    setHtml(this.el.begin, saved ? tx.newRun : `${tx.begin} <kbd>Enter</kbd>`);
    setHtml(this.el.introMusic, `${icon(audio.musicMuted ? 'mute' : 'sound')} ${tx.music}: ${audio.musicMuted ? tx.off : tx.on}`);
    this.input.introPrimary = this.savesView ? () => {} : saved ? () => this.actions.continueRun() : () => this.begin();
  }

  /** Looks at the Core: on the start screen from a little to its left, so it glows beside the column rather than behind it, unless the screen is narrow. */
  private frameCore(game: Game, start: boolean): void {
    this.framedForStart = start;
    const c = game.center(game.heart);
    const a = this.renderer.worldToScreen(c.x, 0, c.y);
    const b = this.renderer.worldToScreen(c.x + 1, 0, c.y);
    const perTile = b.x - a.x;
    const shift = start && innerWidth >= 900 && perTile > 0 ? (innerWidth * 0.16) / perTile : 0;
    this.renderer.focus(c.x - shift, c.y);
  }

  /** Starts the new run, first through the "How it works" pages if they have never been read. */
  private begin(): void {
    if (localStorage.getItem(HOW_SEEN_KEY) === '1') {
      this.input.introOpen = false;
      return;
    }
    this.howPage = 0;
    this.howThenPlay = true;
  }

  private renderHow(): void {
    const tx = t().hud;
    const page = this.howPage!;
    const key = `${page}:${language()}`;
    if (key === this.howKey) return;
    this.howKey = key;
    const [title, text] = tx.how[page];
    const last = page === tx.how.length - 1;
    const dots = tx.how.map((_, k) => `<i class="${k === page ? 'on' : ''}"></i>`).join('');
    setHtml(
      this.el.how,
      `<small>${tx.howTitle}</small><h2>${title}</h2><p>${text}</p><div class="dots">${dots}</div><div class="row"><button class="btn" data-how="back"${page === 0 ? ' disabled' : ''}>${tx.howBack}</button><button class="btn primary" data-how="next">${last ? tx.howDone : tx.howNext} <kbd>Enter</kbd></button></div><button class="btn link" data-how="skip">${tx.howSkip}</button>`,
    );
  }

  /** One tip at a time beside the map, the next only a while after the last was closed, none while tips are off or the game is not running. */
  private updateAdvice(game: Game): void {
    if (game !== this.adviceGame) {
      this.adviceGame = game;
      this.advice = null;
      this.adviceClosedAt = -Infinity;
    }
    const live = this.tipsMode !== 'off' && game.status === 'playing' && !this.input.introOpen;
    const second = Math.floor(game.time);
    if (live && !this.advice && game.time - this.adviceClosedAt >= ADVICE_GAP && second !== this.adviceCheckedAt) {
      this.adviceCheckedAt = second;
      this.advice = nextTip(game, this.tipsSeen, this.tipsMode === 'new') ?? null;
    }
    const tip = live ? this.advice : null;
    this.el.advice.style.display = tip ? '' : 'none';
    const key = tip ? `${tip.id}:${language()}` : '';
    if (key === this.adviceKey) return;
    this.adviceKey = key;
    if (tip) setHtml(this.el.advice, this.adviceHtml(game, tip));
  }

  private adviceHtml(game: Game, tip: Tip): string {
    const tx = t().hud.advice;
    const show = tip.focus(game) ? `<button class="btn" data-advice="show">${tx.showMe}</button>` : '';
    const buttons = `<div class="row">${show}<button class="btn primary" data-advice="ok">${tx.gotIt}</button></div>`;
    const kind = tip.building;
    if (!kind) {
      const nudge = t().nudges[tip.id as NudgeId];
      return `<small>${icon('hint')} ${tx.tip}</small><b>${nudge.title}</b><p>${nudge.text}</p>${buttons}`;
    }
    const attack = BUILDINGS[kind].attack;
    const counters = attack ? counterParts(attack).map((p) => `<div class="counter">${p}</div>`).join('') : '';
    return `<small>${icon('hint')} ${tx.newDefence}</small><b>${BUILDING_ICON[kind] ?? ''} ${t().buildings[kind].name}</b><p>${t().buildings[kind].text}</p>${counters}${buttons}`;
  }

  /** The goal card: one chapter of the goals at a time, its steps in order, the current one with why it matters and where to do it. */
  private updateGoals(game: Game): void {
    const card = this.el.goal;
    const finished = game.objective >= OBJECTIVES.length;
    if (finished && this.goalsDoneAt < 0) {
      this.goalsDoneAt = game.time;
      localStorage.setItem(GOALS_DONE_KEY, '1');
    }
    const shown = game.objective >= 0 && !(finished && game.time - this.goalsDoneAt > GOALS_LINGER) && !this.input.introOpen && game.status === 'playing';
    card.style.display = shown ? '' : 'none';
    const key = `${game.objective}:${this.goalFolded}:${language()}`;
    if (!shown || key === this.goalsKey) return;
    this.goalsKey = key;
    const tx = t().hud.guide;
    if (finished) return setHtml(card, `<p class="stands">${t().hud.goalsDone}</p>`);
    const c = chapterOf(game.objective);
    const chapter = CHAPTERS[c];
    const text = t().chapters[chapter.id];
    const pips = CHAPTERS.map((_, k) => `<i class="${k < c ? 'done' : k === c ? 'on' : ''}"></i>`).join('');
    const head = `<div class="head" data-goal="fold"><small>${tx.goal(c + 1, CHAPTERS.length)}</small><span class="pips">${pips}</span><b>${text.name}</b><span class="fold">${this.goalFolded ? '▸' : '▾'}</span></div>`;
    if (this.goalFolded) return setHtml(card, `${head}<p class="step">${t().objectives[OBJECTIVES[game.objective].id]}</p>`);
    const steps = chapter.steps.map((id) => {
      const k = OBJECTIVES.findIndex((o) => o.id === id);
      const o = OBJECTIVES[k];
      const now = k === game.objective;
      const more = now
        ? `<p class="why">${t().objectiveWhy[id]}</p>${o.needs && BUILDINGS[o.needs].unlockWave && !game.waveSent(BUILDINGS[o.needs].unlockWave!) ? `<p class="why">${icon('lock')} ${t().hud.unlocksWithWave(BUILDINGS[o.needs].unlockWave!)}</p>` : ''}<div class="row">${o.focus(game) || GOAL_CLICKS[id] ? `<button class="btn" data-goal="show">${tx.showMe}</button>` : ''}<button class="btn" data-goal="more">${tx.readMore}</button></div>`
        : '';
      return `<li class="${k < game.objective ? 'done' : now ? 'now' : ''}"><span class="box"></span><div><span class="txt">${t().objectives[id]}</span><span class="reward">${resIcon(o.reward.resource)}+${o.reward.amount}</span>${more}</div></li>`;
    });
    setHtml(card, `${head}<p class="lead">${text.text}</p><ol>${steps.join('')}</ol>`);
  }

  /** Rings the furthest of the goal's buttons that is on screen, until the last is clicked or the goal is done. */
  private updateBeacon(game: Game): void {
    const ring = this.el.beacon;
    const live = this.beaconFor === game.objective && game.status === 'playing' && !this.input.menuOpen && !this.input.codexOpen;
    const steps = live ? (GOAL_CLICKS[OBJECTIVES[game.objective].id]?.(game) ?? []) : [];
    const target = steps
      .map((s) => this.root.querySelector(s))
      .reverse()
      .find((e) => e && e.getClientRects().length > 0);
    ring.style.display = target ? '' : 'none';
    if (!target) return;
    const s = this.uiScale();
    const r = target.getBoundingClientRect();
    ring.classList.toggle('round', target instanceof SVGElement);
    ring.style.left = `${r.left / s}px`;
    ring.style.top = `${r.top / s}px`;
    ring.style.width = `${r.width / s}px`;
    ring.style.height = `${r.height / s}px`;
  }

  /** Opens the Grimoire over the game, at a page or where it was left. */
  private openCodex(id?: string): void {
    this.codex.open(id && this.codex.has(id) ? id : undefined);
    this.input.codexOpen = true;
  }

  /** The Ask tab's answers: control rows sharing a word with the question, then Grimoire pages. */
  private renderAsk(query: string): void {
    const q = query
      .trim()
      .toLowerCase()
      .replace(/^(how do i|how to|wie kann ich|wie)\s*/, '');
    const box = this.el.askResults;
    if (!q) return setHtml(box, '');
    const words = q.split(/\s+/).filter((w) => w.length >= 3);
    const tx = t().hud;
    const plain = (html: string) => html.replace(/<[^>]+>/g, '').toLowerCase();
    const all = [...tx.controls.flatMap((g) => g.rows), ...(this.controlsMode === 'touch' ? tx.touchHelp : [])].map(([key, what]) => ({ key, what, text: plain(`${key} ${what}`) }));
    // A word few rows share says more about the question than one most rows share.
    const weight = (w: string) => 1 / Math.max(1, all.filter((r) => r.text.includes(w)).length);
    const rows = all
      .map((r) => ({ ...r, score: words.filter((w) => r.text.includes(w)).reduce((sum, w) => sum + weight(w), 0) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    const byRarity = words.map((w) => this.codex.search(w)).sort((a, b) => a.length - b.length);
    const pages = this.codex.search(q).length ? this.codex.search(q) : byRarity.flat();
    const links = [...new Map(pages.map((e) => [e.id, e])).values()].slice(0, 6).map((e) => `<a data-entry="${e.id}">${e.icon} ${e.name}</a>`);
    const html = [...rows.map((r) => `<div class="krow"><b>${r.key}</b> ${r.what}</div>`), ...links].join('');
    setHtml(box, html || `<p class="dim">${tx.guide.noResults}</p>`);
    relabelKeys(box);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onSavesKey, true);
    window.removeEventListener('pointerdown', this.onAskDown, true);
    window.removeEventListener('pointerup', this.onAskUp, true);
    this.root.remove();
  }

  private openSaves(view: 'save' | 'load', from: 'menu' | 'start' | 'over'): void {
    this.savesView = { view, from };
    this.savesArm.cancel();
    this.el.saves.style.display = 'flex';
    if (view !== 'save') return;
    const name = this.el.saveName as HTMLInputElement;
    const point = this.actions.savePoint();
    name.value = t().hud.defaultSaveName(point.wave, point.seed);
    name.focus();
    name.select();
  }

  private closeSaves(): void {
    this.savesView = null;
    this.savesArm.cancel();
    this.el.saves.style.display = 'none';
  }

  /** Saves under the typed name; replacing an existing save takes a second press. */
  private commitSave(): void {
    const point = this.actions.savePoint();
    const name = (this.el.saveName as HTMLInputElement).value.trim() || t().hud.defaultSaveName(point.wave, point.seed);
    if (this.actions.listSaves().some((s) => s.name === name) && !this.savesArm.press(`overwrite:${name}`, performance.now() / 1000)) return;
    this.savedAt = { at: performance.now(), ok: this.actions.saveGame(name) };
    this.closeSaves();
  }

  /** The saves panel and the buttons that open it, which show only once there is something to load. */
  private updateSaves(game: Game): void {
    const tx = t().hud;
    const saves = this.actions.listSaves();
    const open = this.savesView;
    if (open && ((open.from === 'menu' && !this.input.menuOpen) || (open.from === 'start' && !this.input.introOpen) || (open.from === 'over' && game.status === 'playing'))) this.closeSaves();
    (this.el.loadGame as HTMLButtonElement).disabled = saves.length === 0;
    this.el.savesRow.style.display = saves.length ? '' : 'none';
    setText(this.el.savesCount, tx.savedGames(saves.length));
    this.el.overLoad.style.display = saves.length ? '' : 'none';
    this.el.retry.classList.toggle('primary', saves.length === 0);
    if (!this.savesView) return;
    const { view, from } = this.savesView;
    const saving = view === 'save';
    const now = performance.now() / 1000;
    this.el.savesCard.classList.toggle('loading', !saving);
    setText(this.el.savesTitle, saving ? tx.saveTitle : tx.loadTitle);
    const point = this.actions.savePoint();
    setHtml(this.el.savesHint, saving ? (point.wave > 0 ? tx.savesWaveStart(point.wave, formatTime(game.time - point.time)) : tx.savesNow) : from === 'menu' ? tx.loadReplaces : tx.loadHint);
    this.el.saveField.style.display = this.el.saveConfirm.style.display = saving ? '' : 'none';
    this.el.savesSub.style.display = saving && saves.length ? '' : 'none';
    this.el.savesEmpty.style.display = !saving && !saves.length ? '' : 'none';
    const typed = (this.el.saveName as HTMLInputElement).value.trim();
    const overwriting = this.savesArm.armed(`overwrite:${typed}`, now);
    setText(this.el.saveConfirm, overwriting ? tx.clickAgain : tx.save);
    this.el.saveConfirm.classList.toggle('danger', overwriting);
    this.savesShown = saves;
    const when = (at: number) => new Date(at).toLocaleString(language(), { dateStyle: 'short', timeStyle: 'short' });
    setHtml(
      this.el.savesList,
      saves
        .map((s, i) => {
          const loadArmed = this.savesArm.armed(`load:${s.name}`, now);
          const deleteArmed = this.savesArm.armed(`delete:${s.name}`, now);
          const load = saving ? '' : `<button class="btn${loadArmed ? ' danger armed' : ''}" data-act="load">${loadArmed ? tx.clickAgain : tx.load}</button>`;
          return `<li data-i="${i}"${saving ? ' data-act="pick"' : ''}><div><span class="name">${escapeHtml(s.name)}</span><small>${escapeHtml(tx.savedRun(s.seed, Math.max(1, s.wave), tx.difficulties[s.difficulty].name))} · ${when(s.savedAt)}</small></div>${load}<button class="btn x${deleteArmed ? ' danger armed' : ''}" data-act="delete" title="${tx.deleteSave}">${deleteArmed ? tx.clickAgain : '✕'}</button></li>`;
        })
        .join(''),
    );
  }

  /** The HUD is scaled as a whole, so screen positions must be divided by this to place things inside it. */
  private uiScale(): number {
    return this.root.getBoundingClientRect().width / this.root.clientWidth || 1;
  }

  /** The spell gems, one per open slot, and the picker of a slot the player clicked. */
  private updateGems(game: Game): void {
    const slots = game.loadout();
    const key = slots.join();
    if (key !== this.gemsKey) {
      this.gemsKey = key;
      const gems = slots.map((kind, i) => ({ tip: `spell:${i}`, icon: kind ? SPELL_ICON[kind] : '', key: SPELL_KEYS[i], attr: `data-spell="${i}"` }));
      this.el.gems.innerHTML = gemsMarkup(gems, CONFIG.spellEmpowerCost.length + 1);
    }
    this.el.gems.querySelectorAll<SVGGElement>('[data-spell]').forEach((b, i) => {
      const kind = slots[i];
      b.classList.toggle('on', this.input.picker === i || (!!kind && this.input.spell === kind));
      if (!kind) return;
      const total = game.spellStat(kind, 'cooldown');
      const left = game.spellCooldown[kind];
      const wave = game.spellReadyAt(kind);
      const share = wave ? (wave - (game.waves?.sent ?? 0)) / SPELLS[kind].cooldownWaves! : total > 0 ? left / total : 0;
      const { x, y } = gemCentre(i, slots.length);
      setAttr(b.querySelector('.cd')!, 'd', sweepPath(x, y, share, slots.length));
      setText(b.querySelector('.cdt')!, wave ? t().hud.waveShort(wave) : left > 0 ? String(Math.ceil(left)) : '');
      b.querySelectorAll('.pip').forEach((pip, p) => pip.classList.toggle('on', p < game.spellLevel[kind]));
      const sealed = !game.waveSent(CONFIG.spellsUnlockWave);
      if (sealed) setText(b.querySelector('.cdt')!, t().hud.waveShort(CONFIG.spellsUnlockWave));
      b.classList.toggle('off', sealed || game.mana < game.spellStat(kind, 'mana') || left > 0 || wave > 0);
    });
    const slot = this.input.picker;
    const panel = this.el.grimoire;
    panel.style.display = slot >= 0 ? 'block' : 'none';
    if (slot < 0) return;
    const tx = t().hud;
    const rows = game.knownSpells().map((k) => {
      const at = slots.indexOf(k);
      const locked = at >= 0 && game.spellLocked(k);
      const wave = game.spellReadyAt(k);
      const where = locked ? `<span class="lock">${icon('lock')} ${wave ? tx.readyAtWave(wave) : tx.spellLocked}</span>` : at >= 0 ? kbd(SPELL_KEYS[at]) : '';
      const level = game.spellLevel[k];
      const next = CONFIG.spellEmpowerCost[level - 1];
      const empower = next === undefined ? tx.fullyEmpowered : tx.pickEmpower(formatCost({ souls: next }, game.resources));
      return `<button class="pick${at === slot ? ' on' : ''}" data-pick="${k}"${game.slotProblem(slot, k) ? ' aria-disabled="true"' : ''}>${SPELL_ICON[k]}<b>${t().spells[k]}</b><span class="dim">${tx.level(level)} · ${tx.manaCost(game.spellStat(k, 'mana'))}</span>${where}<small>${spellText(k, level)}<br><span class="dim">${empower}</span></small></button>`;
    });
    setHtml(panel, `<h4>${tx.spellSlot(keyLabel(SPELL_KEYS[slot]))}</h4>${rows.join('')}`);
  }

  private releaseHeld(): void {
    if (this.heldTip) this.tip = this.tipKey = this.tipAnchor = null;
    this.held?.querySelector('.hold')?.setAttribute('d', '');
    this.held = null;
    this.heldTip = false;
    this.empowerAt = null;
  }

  /** A long-pressed HUD element shows its tooltip beside it, and a spell gem held on past that empowers its spell. */
  private updateHeld(game: Game): void {
    const now = performance.now();
    const held = this.held;
    if (held && this.touches.tick(now).some((g) => g.type === 'longPress')) {
      this.heldTip = true;
      this.swallowClick = true;
      this.tip = held.dataset.tip ?? null;
      this.tipKey = held.dataset.key ?? null;
      this.tipAnchor = held;
      if (held.dataset.spell) this.empowerAt = now + EMPOWER_HOLD_MS;
    }
    const slots = game.loadout();
    const slot = Number(held?.dataset.spell);
    const kind = slots[slot];
    if (!held || !kind || this.empowerAt === null) return;
    const left = this.empowerAt - now;
    const { x, y } = gemCentre(slot, slots.length);
    setAttr(held.querySelector('.hold')!, 'd', left > 0 ? sweepPath(x, y, 1 - left / EMPOWER_HOLD_MS, slots.length) : '');
    if (left > 0) return;
    game.empowerSpell(kind);
    this.empowerAt = null;
  }

  /** Announces each new wave, the champions leading it and the heroes it sends, with a banner under the top bars. */
  effect(e: GameEffect): void {
    if (e.type !== 'waveStart') return;
    const banner = this.el.waveBanner;
    const champions = e.champions.map((c) => `<span class="champ">${icon('champion')}${t().champions[c].name}</span>`);
    const heroes = waveFor(e.number, this.game?.level()).groups.map((g) => `<span>${UNIT_ICON[g.kind]}×${g.count}</span>`);
    banner.innerHTML = `<div class="t">${t().hud.wave(`<b>${e.number}</b>`)}</div><div class="rule"><i></i></div><div class="sub">${[...champions, ...heroes].join('')}</div>`;
    banner.className = e.champions.length ? 'plaque boss' : 'plaque';
    void banner.offsetWidth;
    banner.classList.add('show');
  }

  update(game: Game, paused: boolean, speed: number, audio: AudioSettings): void {
    if (this.game !== game) {
      this.cardFor = -1;
      this.goalsKey = '';
      this.goalsDoneAt = -1;
      this.refused = game.shortage;
      this.bestBefore = bestScore(localStorage, game.seed, game.level());
      this.framedForStart = false;
      this.beaconFor = null;
    }
    this.updateGoals(game);
    this.updateBeacon(game);
    this.updateAdvice(game);
    this.game = game;
    this.paused = paused;
    this.updateHeld(game);
    const tx = t().hud;
    const tipCost = this.tipCost();
    const short = tipCost ? missingResources(game.resources, tipCost) : [];
    const rates = this.rates.update(game.time, game.earned);
    for (const r of RESOURCES) {
      const seg = this.el[`res-${r}`].parentElement!;
      setText(this.el[`res-${r}`], stock(game.resources[r]));
      const eaten = r === 'fungus' ? Math.round(game.upkeep() * 60) : 0;
      const up = rates[r] >= 1 ? tx.perMinute(`+${Math.round(rates[r])}`) : '';
      setText(this.el[`up-${r}`], up);
      setText(this.el[`dn-${r}`], eaten > 0 ? tx.perMinute(`−${eaten}`) : '');
      this.el[`rate-${r}`].style.display = up || eaten > 0 ? '' : 'none';
      seg.classList.toggle('short', short.includes(r));
      seg.classList.toggle('shrinking', eaten > rates[r]);
      const locked = game.era() < RESOURCE_ERA[r];
      const opened = seg.classList.contains('locked') && !locked;
      seg.classList.toggle('locked', locked);
      if (opened) replay(seg, 'opened');
    }
    if (game.shortage !== this.refused) {
      this.refused = game.shortage;
      for (const r of this.refused ? missingResources(game.resources, this.refused.cost) : []) replay(this.el[`res-${r}`].parentElement!, 'flash');
    }
    this.updateCost(tipCost, short);
    const hp = fill(game.heart.hp, game.heart.maxHp);
    setText(this.el.core, String(Math.max(0, Math.ceil(game.heart.hp))));
    setCap(this.el.coreCap, hp, hpTone(hp));
    const loose = game.shardsAtLarge().count;
    setText(this.el.shards, loose > 0 ? String(loose) : '');
    const score = game.score();
    setText(this.el.score, String(score));
    setText(this.el.level, tx.difficulties[game.level()].name);
    if (this.bestBefore !== null && score > this.bestBefore) {
      this.bestBefore = null;
      replay(this.el.scoreBox, 'best');
    }
    setHtml(this.el.seed, performance.now() - this.linkCopiedAt < 2000 ? tx.linkCopied : `${icon('map')} ${tx.copyLinkShort}`);
    setText(this.el.menuSeed, tx.mapSeed(game.seed));
    setHtml(this.el.pop, `${game.popUsed()}<small>/${game.popCap()}</small>`);
    this.el.pop.parentElement!.classList.toggle('full', game.popUsed() >= game.popCap());
    setCap(this.el.popCap, fill(game.popUsed(), game.popCap()));
    const dark = game.buildings.filter((b) => b.built && !game.isPowered(b)).length;
    const cut = game.links.filter((l) => l.hp <= 0).length;
    setHtml(this.el.power, `${icon('power')}${[dark ? tx.unpowered(dark) : '', cut ? tx.cut(cut) : ''].filter(Boolean).join(' · ')}`);
    this.el.power.style.display = dark + cut > 0 ? '' : 'none';
    this.idle = this.idleTracker.update(game.time, game.units, IDLE_AFTER);
    this.el.idle.style.display = this.idle.length ? '' : 'none';
    setText(this.el.idleCount, String(this.idle.length));
    this.el.relicsPill.style.display = game.relics.length ? '' : 'none';
    setText(this.el.relics, String(game.relics.length));
    // Only while some tower can take it, so the glow always means there is something to do right now.
    this.el.relicsPill.classList.toggle('glow', game.relics.some((r) => game.buildings.some((b) => b.faction === 'keeper' && b.built && !b.relic && game.relicFits(b, r))));
    const streak = game.waves?.streak ?? 0;
    this.el.streakPill.style.display = streak > 0 ? '' : 'none';
    setText(this.el.streak, `×${streak}`);

    const era = game.era();
    const w = game.waves;
    if (w) {
      const raiders = game.heroes().filter((h) => h.stance === 'aggressive').length;
      const champions = game
        .heroes()
        .filter((h) => h.champion)
        .map((h) => `<span class="champ-hp">${icon('champion')}<span class="groove thin ember"><i style="width:${Math.ceil((100 * h.hp) / h.maxHp)}%"></i></span></span>`)
        .join('');
      const now = raiders > 0 ? `${champions}<span class="warn">${tx.raidersLeft(raiders)}</span> · ` : '';
      setHtml(this.el.raid, `${now}${w.next.modifiers.map(modifierChip).join('')}`);
      setText(this.el.waveNo, String(w.next.number));
      const breakAt = w.sent === 0 ? 0 : w.clearedAt;
      const march = w.sent === 0 ? 0 : fill((w.clearedAt ?? game.time) - w.launchedAt, CONFIG.waveMaxInterval);
      const breakFrom = w.clearedAt === undefined ? march : Math.max(march, 1 - CONFIG.waveBreak / CONFIG.waveMaxInterval);
      const done = breakAt === undefined ? march : breakFrom + (1 - breakFrom) * fill(game.time - breakAt, w.nextAt - breakAt);
      const [m, b, elapsed] = [march, breakFrom, done].map((x) => Math.round(100 * x));
      this.el.ring.style.background = `repeating-conic-gradient(#0c0806 0 1.2deg, #0000 0 30deg), conic-gradient(#ff5a44 0 ${m}%, #555 0 ${b}%, ${w.sent === 0 ? '#5aa8ff' : 'var(--soul)'} 0 ${elapsed}%, #ffffff18 0)`;
      this.el.waveHand.style.transform = `rotate(${180 + 3.6 * elapsed}deg)`;
      this.el.ring.classList.toggle('soon', (w.sent === 0 || w.resting(game)) && w.nextAt - game.time <= 5);
      this.updateScout(game, elapsed);
    }

    const placingItem = this.input.placing;
    const placingMenu = placingItem ? TRAY_SECTIONS.findIndex((s) => s.items.includes(placingItem)) : -1;
    for (const b of this.crestButtons) {
      const crest = b.dataset.crest!;
      b.classList.toggle('on', crest === 'wall' ? this.input.tool === 'wall' : this.input.tray === Number(crest) || (!this.input.trayOpen && placingMenu === Number(crest)));
    }
    setAttr(this.el.manaFill, 'stroke-dasharray', `${((100 * game.mana) / game.manaCap()).toFixed(1)} 100`);
    this.updateGems(game);
    const knob = this.el.sideKnob;
    knob.classList.toggle('on', !!this.input.side);
    knob.classList.toggle('pulse', !this.hubSeen);
    this.el.menuKnob.classList.toggle('on', this.input.menuOpen);
    this.el.side.style.display = this.input.side ? 'block' : 'none';
    this.el.sideTabs.classList.toggle('open', !!this.input.side);
    setText(this.el.sideTitle, `${tx.guide.title} · ${this.input.side === 'controls' ? tx.guide.controls : tx.guide.ask}`);
    this.el.sideTabs.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.input.side));
    this.el.ask.style.display = this.input.side === 'ask' ? '' : 'none';
    this.el.controls.style.display = this.input.side === 'controls' ? '' : 'none';
    this.el.showGoals.style.display = game.objective < 0 ? '' : 'none';
    this.el.keysList.style.display = this.controlsMode === 'keys' ? '' : 'none';
    this.el.touchList.style.display = this.controlsMode === 'touch' ? '' : 'none';
    this.el.controls.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.classList.toggle('primary', b.dataset.mode === this.controlsMode));
    this.codex.el.style.display = this.input.codexOpen && game.status === 'playing' ? '' : 'none';
    if (this.input.codexOpen) this.asking = false;
    this.el.asking.style.display = this.asking ? '' : 'none';
    this.root.classList.toggle('asking', this.asking);
    this.codex.meet(game);
    this.updateTree(game);
    this.el.pause.classList.toggle('on', paused);
    setText(this.el.pause, paused ? '▶' : '❚❚');
    for (const b of this.speedButtons) b.classList.toggle('on', Number(b.dataset.speed) === speed);
    this.el.tray.querySelectorAll<HTMLElement>('.tsec').forEach((sec) => (sec.style.display = Number(sec.dataset.section) === this.input.tray ? '' : 'none'));
    setHtml(this.el.menuMusic, `${icon(audio.musicMuted || !audio.music ? 'mute' : 'sound')} ${tx.music}`);
    setHtml(this.el.menuSfx, `${icon(audio.sfxMuted || !audio.sfx ? 'mute' : 'sound')} ${tx.sounds}`);
    setHtml(this.el.menuScale, `‹ ${Math.round(100 * this.uiScale())}% ›`);
    setText(this.el.menuTips, `‹ ${tx.tipsModes[this.tipsMode]} ›`);
    for (const bus of ['music', 'sfx'] as const) {
      const slider = this.el[`${bus}Volume`] as HTMLInputElement;
      const value = String(audio[`${bus}Muted`] ? 0 : Math.round(audio[bus] * 100));
      if (slider.value !== value) slider.value = value;
    }

    this.el.tray.style.display = this.input.trayOpen ? 'block' : 'none';
    for (const [kind, card] of this.trayCards) {
      const def = BUILDINGS[kind];
      const locked = !!buildLock(game, kind);
      const why = def.era > era ? t().eras[def.era] : def.requires && !game.techs.has(def.requires) ? t().techs[def.requires].name : def.unlockWave ? t().hud.waveShort(def.unlockWave) : '';
      setHtml(card.querySelector<HTMLElement>('.ct')!, locked ? `<span class="why">${icon('lock')} ${why}</span>` : formatCost(game.buildingCost(kind), game.resources));
      card.classList.toggle('locked', locked);
      card.classList.toggle('poor', !locked && !game.canAfford(game.buildingCost(kind)));
    }

    this.updateCard(game);
    this.updateToasts(game);

    this.updateStack(game);

    const tip = this.describeTip(game);
    const info = this.input.codexOpen ? '' : ((tip && this.tipKey ? tip.replace('</b>', `</b> ${kbd(this.tipKey)}`) : tip) ?? (this.input.introOpen || this.input.menuOpen || this.input.overHud ? '' : this.describeHover(game)));
    this.hoverEntry = tip ? entryForTip(this.tip!, game, this.input.selectedBuilding) : !info ? null : this.input.placing ? `b:${this.input.placing}` : entryForPick(this.input.hover, game);
    const more = info && this.hoverEntry && !this.heldTip ? `<div class="more">${kbd(CODEX_KEY)} ${tx.guide.readMore}</div>` : '';
    this.placeTip(info + more);
    this.minimap.draw(performance.now() / 1000);
    const intro = this.input.introOpen && game.status === 'playing';
    this.root.classList.toggle('starting', intro);
    if (intro !== this.framedForStart) this.frameCore(game, intro);
    this.el.intro.style.display = intro ? '' : 'none';
    if (intro) this.updateStart(game, audio);
    this.el.paused.style.display = paused && !this.input.menuOpen && !intro && game.status === 'playing' ? 'block' : 'none';
    this.el.pausedChip.style.display = this.scoutOpen || this.scoutHover ? 'none' : '';
    this.updateSaves(game);
    this.el.menuBackdrop.style.display = this.input.menuOpen && game.status === 'playing' && !this.savesView ? 'flex' : 'none';
    if (!this.input.menuOpen) this.menuArm.cancel();
    setText(this.el.saveGame, performance.now() - this.savedAt.at < 2000 ? (this.savedAt.ok ? tx.gameSaved : tx.saveFailed) : tx.saveGame);
    const menuLabels: Record<string, string> = { restartMap: tx.restart, menuNewMap: tx.newMap, quit: tx.quit };
    for (const [name, label] of Object.entries(menuLabels)) {
      const armed = this.menuArm.armed(name, performance.now() / 1000);
      setHtml(this.el[name], armed ? tx.clickAgain : label);
      this.el[name].classList.toggle('danger', armed || name === 'quit');
      this.el[name].classList.toggle('armed', armed);
    }

    this.el.overlay.style.display = game.status === 'playing' ? 'none' : 'flex';
    if (game.status !== 'playing') {
      const waves = game.waves?.cleared(game) ?? 0;
      this.el.overlayTitle.textContent = game.abandoned ? tx.runEnded : tx.defeat;
      this.el.overlayText.textContent = game.abandoned ? tx.abandonedText(waves) : tx.lostText(game.coreName(), waves);
      const stats: [string, string | number][] = [
        [tx.stats.score, game.score()],
        [tx.stats.waves, waves],
        [tx.stats.time, formatTime(game.time)],
        [tx.stats.map, `#${game.seed}`],
        [tx.stats.difficulty, tx.difficulties[game.level()].name],
      ];
      if (this.result?.game !== game) this.result = { game, ...recordBest(localStorage, game.seed, game.score(), game.level()) };
      const newBest = this.result.previous !== null && game.score() > this.result.previous;
      setHtml(this.el.overlayStats, stats.map(([label, value], k) => `<div class="stat"><span class="round${k === 0 && newBest ? ' on' : ''}">${value}</span><small>${label}</small></div>`).join(''));
      setHtml(this.el.overlayBest, `${tx.report.best(this.result.best)}${newBest ? ` <b>${tx.report.newBest}</b>` : ''}`);
      setHtml(this.el.overlayReport, this.report(game, !game.abandoned));
      setHtml(this.el.copyResult, performance.now() - this.resultCopiedAt < 2000 ? tx.report.copied : `${icon('map')} ${tx.report.copyResult}`);
    } else {
      this.el.share.style.display = 'none';
    }
  }

  private report(game: Game, defeat: boolean): string {
    const tx = t().hud.report;
    const s = game.stats;
    const lines: string[] = [];
    const row = (label: string, value: string | number, groove = '') => lines.push(`<span>${label}</span>${groove}<span class="v${groove ? '' : ' wide'}">${value}</span>`);
    const groove = (tone: string, ratio: number) => `<div class="groove ${tone}"><i style="width:${Math.round(100 * ratio)}%"></i></div>`;
    const note = (text: string) => text && lines.push(`<small>${text}</small>`);
    const deadly = deadliest(s);
    if (defeat && deadly) lines.push(`<p class="reason">${tx.mostLost(t().units[deadly.kind].name, deadly.wave)}</p>`);
    const core = game.heart;
    const hp = fill(core.hp, core.maxHp);
    row(tx.coreHp, hp < 1 ? wholeHp(core.hp, core.maxHp).join(' / ') : tx.noLoss, groove(hpTone(hp), hp));
    const lost = coreLostByWave(s, game.waves?.sent ?? 0);
    const worst = lost.indexOf(Math.max(0, ...lost));
    if (worst >= 0 && lost[worst] > 0) note(tx.worstWave(worst + 1, Math.ceil(lost[worst])));
    const stolen = s.escapes.length + s.shardsRecovered;
    row(tx.shards, `${s.shardsRecovered} / ${stolen}`, groove('amber', fill(s.shardsRecovered, stolen)));
    const slain = Object.values(s.kills).reduce((a, b) => a + b, 0);
    const sent = heroesSent(game.waves?.sent ?? 0);
    row(tx.slain, `${slain} / ${sent}`, groove('ember', fill(slain, sent)));
    note(topKills(s, 3).map(([kind, n]) => `${t().units[kind].name} ${n}`).join(' · '));
    row(tx.spells, game.spellsCast);
    const earned = RESOURCES.filter((r) => game.earned[r] >= 1).map((r) => `${resIcon(r)}${Math.floor(game.earned[r])}`);
    if (earned.length) row(tx.earned, earned.join(' '));
    return lines.join('');
  }

  /** Shows the tooltip beside its element (below for the top bars, measured from the bar's edge so every tip in a bar sits at the same height, and for the pause menu, whose buttons sit above its credits; left of the stacked goals knob and its tabs, so a tip never covers the next button; above elsewhere), or beside the pointer over the map, kept on screen. */
  private placeTip(html: string): void {
    const el = this.el.tip;
    setHtml(el, html);
    el.style.display = html ? 'block' : 'none';
    if (!html) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const s = this.uiScale();
    const anchor = this.tipAnchor?.isConnected ? this.tipAnchor.getBoundingClientRect() : null;
    const p = this.input.pointer;
    const screen = anchor ?? { left: p.x - 12, right: p.x + 12, top: p.y - 12, bottom: p.y + 18, width: 24 };
    const bar = anchor ? this.tipAnchor!.closest(TOP_BAR) : null;
    const edge = bar && bar.id !== 'scout' ? bar.getBoundingClientRect() : screen;
    const box = { left: screen.left / s, top: edge.top / s, bottom: edge.bottom / s, width: screen.width / s };
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    const below = !!bar || (!!anchor && !!this.tipAnchor!.closest('#menu'));
    const above = box.top - h - TIP_GAP;
    const under = box.bottom + TIP_GAP;
    const left = !!anchor && !!this.tipAnchor!.closest(SIDE_COLUMN);
    const middle = (screen.top + screen.bottom) / 2 / s - h / 2;
    const y = left ? middle : below ? (under + h > height ? above : under) : above < TIP_GAP ? under : above;
    const x = left ? box.left - w - TIP_GAP : box.left + box.width / 2 - w / 2;
    el.style.left = `${Math.round(Math.min(width - w - TIP_GAP, Math.max(TIP_GAP, x)))}px`;
    el.style.top = `${Math.round(Math.min(height - h - TIP_GAP, Math.max(TIP_GAP, y)))}px`;
  }

  /** One bar for the selection and the hand; the hand is the passing state, so it takes the bar while anything is held. */
  private updateStack(game: Game): void {
    const tx = t().hud;
    const holding = game.hand.length > 0;
    const selected = holding ? [] : game.commandable([...this.input.selection]);
    this.el.stack.style.display = holding || selected.length ? 'flex' : 'none';
    this.el.hand.style.display = holding ? 'flex' : 'none';
    this.el.selection.style.display = selected.length ? 'flex' : 'none';
    if (holding) {
      const names = [...new Set(game.hand.map(unitName))].join(', ');
      setHtml(this.el.hand, `<span class="round small on">${icon('hand')}<span class="badge">${game.hand.length}</span></span><span class="txt">${tx.holding(names)}</span><span class="hint" data-tip="hand">${tx.handHint}</span>`);
    }
    if (!selected.length) return;
    const kinds = selectionKinds(game, selected.map((u) => u.id));
    const rest = kinds.slice(3).reduce((s, k) => s + k.count, 0);
    const wells = kinds.slice(0, 3).map((k) => `<button class="round small" data-kind="${k.kind}" data-tip="sel:${k.kind}">${UNIT_ICON[k.kind]}<span class="badge">${k.count}</span></button>`);
    const label = kinds.length === 1 ? `<span class="txt">${t().units[kinds[0].kind].name}</span>` : rest ? `<span class="more">+${rest}</span>` : '';
    setHtml(this.el.selKinds, wells.join('') + label);
    setHtml(this.el.selGroups, this.input.groupKeys.map((k) => `<b>${k.slice(-1)}</b>`).join(''));
    const lit = (el: HTMLElement, n: number) => {
      el.classList.toggle('on', n === selected.length);
      el.classList.toggle('some', n > 0 && n < selected.length);
    };
    const guarding = selected.filter((u) => u.stance === 'guard').length;
    lit(this.el.selAggressive, selected.length - guarding);
    lit(this.el.selGuard, guarding);
    lit(this.el.selRetreat, selected.filter((u) => u.retreat).length);
  }

  private updateToasts(game: Game): void {
    const toasts = (this.toasts = groupMessages(game.messages, game.time, TOAST_TTL, 4));
    const go = `<span class="go">${icon('range')}${t().hud.go}</span>`;
    setHtml(
      this.el.toasts,
      toasts
        .map((t, k) => {
          const at = t.level === 'critical' && t.at;
          return `<div class="toast stone ${t.level}${at ? ' at' : ''}" data-toast="${k}"><span class="lv"></span>${t.text}${t.count > 1 ? `<span class="n">×${t.count}</span>` : ''}${at ? go : ''}<span class="life"></span></div>`;
        })
        .join(''),
    );
    this.el.toasts.querySelectorAll<HTMLElement>('.toast').forEach((e, k) => {
      const ttl = toastTtl(toasts[k].level, TOAST_TTL);
      e.style.opacity = String(Math.min(1, (ttl - toasts[k].age) / 2));
      e.style.setProperty('--life', String(Math.max(0, 1 - toasts[k].age / ttl)));
    });
  }

  private buildCard(b: Building): void {
    const def = BUILDINGS[b.kind];
    const tx = t().hud;
    const actions = buildingActions(b);
    // Only the cells on the command grid's current page are drawn, each with the key of its cell.
    const cells = cardCells(b, this.input.cardPage).map((c) => (c ? actionKey(c) : ''));
    const keyOf = (a: BuildingAction) => GRID[cells.indexOf(actionKey(a))];
    const onPage = (a: BuildingAction) => cells.includes(actionKey(a));
    const units = actions.filter((a) => a.type === 'unit' && onPage(a));
    const upgrades = actions.filter((a) => a.type === 'upgrade' || a.type === 'advance' || a.type === 'mastery');
    const era = this.game.nextEra();
    const branches = actions.filter((a) => a.type === 'branch');
    const slot = (a: BuildingAction) => {
      const k = actions.indexOf(a);
      return `<span class="slot"><button class="round small" data-slot="${k}" data-tip="${actionKey(a)}">${iconOf(a)}${kbd(keyOf(a))}</button><span class="cost"></span></span>`;
    };
    const levelUp = (a: BuildingAction) => {
      const k = actions.indexOf(a);
      const tip = a.type === 'advance' ? `t:${era ?? 'era4'}` : actionKey(a);
      const label = a.type === 'branch' ? BRANCH_ICON[a.branch] : icon('upgrade');
      return `<button class="round tiny" data-slot="${k}" data-key="${keyOf(a)}" data-tip="${tip}">${label}</button>`;
    };
    const pages = cardPages(b);
    const pager = pages > 1 ? `<button class="chip on" data-page="1" title="${tx.nextPage}">${Math.min(this.input.cardPage, pages - 1) + 1} / ${pages} ${kbd(PAGE_KEY)}</button>` : '';
    const queue = `<span class="sep" data-c="queueSep"></span><span class="queue" data-c="queue"></span>`;
    const label = (text: string, right = '') => `<div class="q"><span>${text}</span>${right}</div>`;
    this.el.card.innerHTML = `
      <div class="hd">
        <span class="round small" data-tip="c:about">${BUILDING_ICON[b.kind]}</span>
        <span class="name" data-tip="c:about"><span data-c="name"></span>${own(b) ? '' : ` <span class="dim">· ${tx.heroes}</span>`}</span>
        ${own(b) && levels(this.game, b).max > 1 ? `<span class="pips" data-c="pips" data-tip="c:level"></span><span data-c="upgrade">${upgrades.map(levelUp).join('')}</span><span data-c="branch">${branches.map(levelUp).join('')}</span><button class="round tiny on" data-c="levelUp" data-cancel-level="1" title="${tx.clickToCancel}"><span data-c="levelUpIcon"></span><svg class="arc soul progress" viewBox="0 0 42 42"><circle class="track" cx="21" cy="21" r="19"/><circle cx="21" cy="21" r="19" pathLength="100" transform="rotate(-90 21 21)"/></svg></button>` : ''}
        <button class="round tiny close" data-close="1" title="${tx.close}">×</button>
      </div>
      <div class="groove hp" data-c="hpBar"><i data-c="hp"></i><span class="lbl" data-c="status"></span></div>
      ${def.attack ? `<div class="chips"><span class="stats" data-c="tower"></span>${this.game.hasTargetMode(b) ? '<button class="chip on" data-c="target" data-target="1" data-tip="c:target"></button>' : ''}</div><div class="chips" data-c="counters"></div>` : ''}
      ${def.attack && own(b) ? '<div class="rank"><span class="banner" data-c="banner" data-tip="c:rank"></span><span class="nm" data-c="rank" data-tip="c:rank"></span><span data-c="rankXp"></span><span class="dim" data-c="rankNote"></span></div>' : ''}
      ${def.trait && own(b) ? '<div class="chips" data-c="trait"></div>' : ''}
      ${def.awakening && own(b) ? '<div class="chips" data-c="awakening"></div>' : ''}
      ${leavesRuin(b.kind) && own(b) ? '<div class="chips" data-c="ruin"></div>' : ''}
      ${def.attack && own(b) ? '<div class="chips" data-c="relic"></div>' : ''}
      ${commandOf(b) && own(b) ? '<div class="chips" data-c="command"></div>' : ''}
      ${own(b) ? '<div class="chips" data-c="power"></div>' : ''}
      ${own(b) && this.game.produce(b) ? '<div class="chips"><button class="chip on" data-c="priority" data-priority="1" data-tip="c:priority"></button></div>' : ''}
      ${own(b) && def.attack?.swallow ? `${label(`${tx.belly} <span data-c="bellyRoom"></span>`)}<div class="chips" data-c="belly"></div>` : ''}
      ${own(b) && def.garrison ? `${label(`${tx.garrison} <span data-c="room"></span>`, '<span class="unmanned" data-c="unmanned" data-tip="c:garrison"></span>')}<div class="row seats" data-c="garrison"></div><div class="chips" data-c="perks"></div>` : ''}
      ${units.length ? `${label(tx.train, `${pager}<span data-c="queueCount"></span>`)}${trainsFighters(b) ? `<div class="hint">${tx.rallyHint}</div>` : ''}<div class="row slots">${units.map(slot).join('')}${queue}</div>` : ''}
      ${own(b) && b.kind === 'archive' ? `${label(tx.research, '<span data-c="queueCount"></span>')}<div class="row slots"><button class="btn" data-tree="1">${icon('archive')} ${tx.researchTree.open} ${kbd(TARGET_KEY)}</button>${queue}</div>` : ''}
      ${b.faction === 'keeper' && b.kind !== 'heart' ? `<div class="ft"><button class="btn" data-move="1" data-tip="move:">${tx.move}</button><button class="btn danger" data-c="demolish" data-demolish="1" data-tip="demolish:">${tx.demolish}</button></div>` : ''}`;
    this.cardFor = b.id;
    this.cardLevel = this.cardState(this.game, b);
    this.queueKey = 'unset';
  }

  /** What the card's slots depend on: its level, the next era, finished research (which leaves the pages) and the page shown. */
  private cardState(game: Game, b: Building): string {
    return `${b.level}/${game.nextEra()}/${game.techs.size}/${this.input.cardPage}`;
  }

  private updateTree(game: Game): void {
    if (this.input.treeOpen && (game.status !== 'playing' || !game.archive())) this.input.treeOpen = false;
    const open = this.input.treeOpen;
    if (open && this.tree.el.style.display === 'none') {
      this.tree.el.style.display = '';
      this.tree.shown();
    } else if (!open) this.tree.el.style.display = 'none';
    if (open) this.tree.update();
  }

  private updateCard(game: Game): void {
    const b = this.input.selectedBuilding;
    this.el.card.style.display = b ? 'block' : 'none';
    if (!b) return;
    if (this.cardFor !== b.id || this.cardLevel !== this.cardState(game, b)) this.buildCard(b);
    const def = BUILDINGS[b.kind];
    const tx = t().hud;
    const ratio = b.built || b.ruined ? b.hp / b.maxHp : b.progress / def.buildTime;
    const card = this.el.card;
    const part = (name: string) => card.querySelector<HTMLElement>(`[data-c="${name}"]`);
    setAttr(part('hpBar')!, 'class', `groove hp ${b.built || b.ruined ? hpTone(ratio) : 'soul'}`);
    setAttr(part('hp')!, 'style', `width:${Math.round(100 * ratio)}%`);
    part('name')!.textContent = buildingName(game, b);
    const rearmSpeed = def.trap && game.onChokePoint(b) ? CONFIG.chokeTrap.rearmSpeed : 1;
    const trapState = def.trap && b.built ? (b.sprung ? tx.sprung : b.cooldown > 0 ? tx.rearming(Math.ceil(b.cooldown / rearmSpeed)) : tx.armed) : '';
    part('status')!.textContent = b.built ? `${wholeHp(b.hp, b.maxHp).join(' / ')}${trapState}${def.attack && game.jammed(b) ? ` · ${tx.jammed}` : ''}` : b.ruined ? tx.ruined(Math.floor(100 * ratio)) : tx.underConstruction(Math.floor(100 * ratio));
    const pips = part('pips');
    if (pips) {
      const { level, max } = levels(game, b);
      setHtml(pips, Array.from({ length: max }, (_, k) => `<b class="${k < level ? 'on' : ''}"></b>`).join(''));
    }
    const chip = (tip: string, text: string) => `<span class="chip" data-tip="c:${tip}">${text}</span>`;
    const towerLine = part('tower');
    if (towerLine) {
      const attack = game.towerAttack(b)!;
      const traits = attackTraits(attack).map((t) => `<span class="chip tag">${t}</span>`);
      setHtml(
        towerLine,
        [attack.swallow ? '' : chip('damage', `${icon('damage')} ${Math.round(game.towerDamage(b))}`), chip('range', `${icon('range')} ${+game.towerRange(b).toFixed(1)}`), ...traits].join(''),
      );
    }
    const counters = part('counters');
    if (counters) setHtml(counters, counterParts(game.towerAttack(b)!).map((c) => `<span class="chip tag">${c}</span>`).join(''));
    const target = part('target');
    if (target) setHtml(target, `${tx.targetModes[b.target].name} ${kbd(TARGET_KEY)}`);
    const priority = part('priority');
    if (priority) setHtml(priority, tx.priority(!!b.priority));
    const rankLine = part('rank');
    if (rankLine) {
      const state = bannerState(game, b);
      const { rank } = state;
      const xp = Math.floor(b.xp ?? 0);
      const next = CONFIG.towerRankXp[rank];
      const nextName = t().towerRanks[rank + 1];
      const capped = next !== undefined && rank >= state.cap;
      setHtml(part('banner')!, bannerSvg(state, 26, false));
      setText(rankLine, t().towerRanks[rank]);
      setAttr(rankLine, 'class', rank ? 'nm' : 'nm raw');
      setText(part('rankXp')!, next === undefined ? tx.rankMax(xp) : capped ? tx.rankEnough(xp, nextName) : tx.rankProgress(xp, next, nextName));
      const bonus = rankBonus(rank);
      setHtml(part('rankNote')!, capped ? `<span class="lock">${icon('lock')} ${tx.rankCapped}</span>` : rank ? tx.rankBonus(bonus.damage, bonus.hp) : tx.rankNoBonus);
    }
    const traitLine = part('trait');
    if (traitLine) {
      const locked = !game.towerTrait(b);
      setHtml(traitLine, `<span class="chip${locked ? ' dim' : ''}" data-tip="c:trait">${t().buildings[b.kind].trait!.name}</span>${locked ? `<span class="chip tag dim">${tx.traitLocked(t().towerRanks[CONFIG.traitRank])}</span>` : ''}`);
    }
    const awakeningLine = part('awakening');
    if (awakeningLine) {
      const locked = !game.towerAwakening(b);
      setHtml(awakeningLine, `<span class="chip${locked ? ' dim' : ''}" data-tip="c:awakening">${t().buildings[b.kind].awakening!.name}</span>${locked ? `<span class="chip tag dim">${tx.traitLocked(t().towerRanks[CONFIG.awakeningRank])}</span>` : ''}`);
    }
    const ruinLine = part('ruin');
    if (ruinLine) {
      ruinLine.style.display = b.ruined ? '' : 'none';
      if (b.ruined) setHtml(ruinLine, `<span class="chip">${tx.revives(Math.round(CONFIG.towerReviveShare * 100))}</span>`);
    }
    const commandLine = part('command');
    if (commandLine) {
      const id = commandOf(b)!;
      const shown = game.era() >= COMMAND.fromEra && b.built;
      commandLine.style.display = shown ? '' : 'none';
      if (shown) {
        const name = t().commands[id].name;
        const pct = Math.floor((100 * (b.commandCharge ?? 0)) / COMMAND.charge);
        const use = commandReady(game, b)
          ? `<button class="btn primary${this.input.commanding === b.id ? ' on' : ''}" data-command="use" data-tip="c:command">${name} ${kbd(COMMAND_KEY)}</button>`
          : `<span class="chip dim" data-tip="c:command">${name} · ${pct}%</span>`;
        setHtml(commandLine, `${use}<button class="btn" data-command="auto" data-tip="c:commandAuto">${b.commandManual ? tx.commandManual : tx.commandAuto}</button>`);
      }
    }
    const relicLine = part('relic');
    if (relicLine) {
      const fitting = [...new Set(game.relics)].filter((r) => b.built && !b.relic && game.relicFits(b, r));
      const offer = (r: RelicKind) => {
        const n = game.relics.filter((x) => x === r).length;
        return `<button class="btn" data-socket="${r}" data-tip="relic:${r}">${icon('relic')} ${t().relics[r].name}${n > 1 ? ` ×${n}` : ''}</button>`;
      };
      const html = b.relic ? chip('relic', `${icon('relic')} ${t().relics[b.relic].name}`) : fitting.length ? `<span class="chip tag">${tx.socketRelic}</span>${fitting.map(offer).join('')}` : '';
      setHtml(relicLine, html);
      relicLine.style.display = html ? '' : 'none';
    }
    const powerLine = part('power');
    if (powerLine) {
      const bits: string[] = [];
      const reached = game.reachedUpgrades(b);
      const bonus = reached.at(-1);
      const houses = housing(game, b);
      if (houses) bits.push(chip('houses', `${icon('pop')} ${houses}`));
      const made = game.produce(b);
      if (made && b.built) bits.push(chip('stock', `${resIcon(made)} ${Math.floor(b.stock ?? 0)} / ${game.farmCap(b)}`));
      if (def.mine && b.built && game.farmGrowth(b) === 0) bits.push(`<span class="chip warn">${tx.exhausted}</span>`);
      if (def.heals && b.kind !== 'heart') bits.push(chip('heals', `${icon('heal')} ${game.healRadius(b)}${bonus?.healMul ? ` · +${Math.round((bonus.healMul - 1) * 100)}%` : ''}`));
      if (b.kind === 'heart' || def.relay) {
        const cut = game.links.filter((l) => (l.a === b.id || l.b === b.id) && l.hp <= 0).length;
        const tip = b.kind === 'heart' ? 'domain' : 'power';
        bits.push(chip(tip, `${icon(b.kind === 'heart' ? 'core' : 'power')} ${game.supplyRadius(b)}`));
        if (cut) bits.push(`<span class="chip warn" data-tip="c:${tip}">${tx.linesCut(cut)}</span>`);
      }
      if (b.kind !== 'heart' && !game.isPowered(b)) bits.push(`<span class="chip warn" data-tip="c:unpowered">${icon('power')} ${tx.noPower}${b.built ? tx.crumbling : ''}</span>`);
      setHtml(powerLine, bits.join(''));
      powerLine.style.display = bits.length ? '' : 'none';
    }
    const belly = part('belly');
    if (belly) {
      const held = b.belly ?? [];
      setText(part('bellyRoom')!, `· ${held.length} / ${game.towerAttack(b)!.swallow}`);
      setHtml(belly, held.map((u) => `<span class="chip">${UNIT_ICON[u.kind]} ${unitName(u)} · ${wholeHp(u.hp, u.maxHp).join(' / ')}</span>`).join(''));
    }
    const garrison = part('garrison');
    if (garrison) {
      const unmanned = b.garrison.length === 0;
      setText(part('room')!, `· ${b.garrison.length} / ${game.crewSlots(b)}`);
      setText(part('unmanned')!, unmanned && game.unmannedMul() < 1 ? tx.unmanned(Math.round(CONFIG.unmannedDamageMul * 100)) : '');
      const seats = b.garrison.map((u) => {
        const rank = game.crewRank(u);
        return `<span class="round small" title="${tx.crewRank(unitName(u), rank)}">${UNIT_ICON[u.kind]}<svg class="arc" viewBox="0 0 42 42"><circle cx="21" cy="21" r="19.5" pathLength="100" transform="rotate(-90 21 21)"/></svg>${rank ? `<kbd>${ROMAN[rank]}</kbd>` : ''}</span>`;
      });
      for (let k = b.garrison.length; k < game.crewSlots(b); k++) seats.push(`<span class="round small seat${unmanned && game.unmannedMul() < 1 ? ' warn' : ''}" data-tip="c:garrison"></span>`);
      setHtml(garrison, `${seats.join('')}${b.garrison.length ? `<button class="btn danger" data-release="1">${tx.release}</button>` : ''}`);
      garrison.querySelectorAll('.arc').forEach((arc, k) => {
        const u = b.garrison[k];
        setAttr(arc, 'class', `arc ${hpTone(u.hp / u.maxHp)}`);
        setAttr(arc.firstElementChild!, 'stroke-dasharray', `${Math.round((100 * u.hp) / u.maxHp)} 100`);
      });
      setHtml(part('perks')!, crewPerks(game, b).map((p) => chip('crew', p)).join(''));
    }

    const actions = buildingActions(b);
    const full = b.queue.length >= CONFIG.queueLimit;
    card.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((button) => {
      const a = actions[Number(button.dataset.slot)];
      if (a.type === 'unit') {
        button.disabled = !b.built || !game.isPowered(b) || full || !game.trainable(b).includes(a.unit) || !game.canTrain(a.unit) || !game.canAfford(game.unitCost(a.unit));
        setHtml(button.nextElementSibling as HTMLElement, formatCost(game.unitCost(a.unit), game.resources));
      } else {
        if (a.type === 'advance') {
          const era = game.nextEra();
          button.disabled = !b.built || !era || !game.canResearch(era) || !game.canAfford(TECHS[era].cost);
        } else if (a.type === 'branch') {
          button.disabled = !game.canBranch(b, a.branch) || !game.canAfford(def.branches![a.branch].cost);
        } else if (a.type === 'mastery') {
          const mastery = game.nextMastery(b);
          button.style.display = mastery ? '' : 'none';
          button.disabled = !mastery || !game.canMaster(b) || !game.canAfford(mastery.cost);
        } else {
          button.style.display = b.level >= 3 && def.masteredBy ? 'none' : '';
          const up = game.nextUpgrade(b);
          button.disabled = !up || !game.canUpgrade(b) || !game.canAfford(up.cost);
        }
        button.classList.toggle('on', !button.disabled);
      }
    });
    const itemTime = (q: QueueItem) =>
      q.type === 'unit' ? UNIT_STATS[q.unit].trainTime : q.type === 'tech' ? TECHS[q.tech].time : q.type === 'branch' ? def.branches![q.branch].time : q.type === 'mastery' ? (game.nextMastery(b)?.time ?? 1) : (game.nextUpgrade(b)?.time ?? 1);
    const sweep = (well: Element, q: QueueItem) => setAttr(well.querySelector('.sweep path')!, 'd', sweepPath(19, 19, q.remaining / itemTime(q)));
    const upgradeRow = part('upgrade');
    if (upgradeRow) upgradeRow.style.display = !b.levelUp && (game.nextUpgrade(b) || game.nextMastery(b) || (actions.some((a) => a.type === 'advance') && game.nextEra())) ? '' : 'none';
    const branchRow = part('branch');
    if (branchRow) branchRow.style.display = !b.levelUp && b.level === 2 && b.branch < 0 ? '' : 'none';
    const levelUpSlot = part('levelUp');
    if (levelUpSlot) {
      levelUpSlot.style.display = b.levelUp ? '' : 'none';
      if (b.levelUp) {
        setHtml(part('levelUpIcon')!, iconOf(b.levelUp));
        setAttr(levelUpSlot.querySelector('.progress circle:last-child')!, 'stroke-dasharray', `${(100 * (1 - b.levelUp.remaining / itemTime(b.levelUp))).toFixed(1)} 100`);
      }
    }

    const queue = part('queue');
    if (queue) {
      // A parallel building works on its first items at once, and never queues the same thing twice, so its runs are single items.
      const running = def.parallel ? b.level : 1;
      const runs: { q: QueueItem; id: string; last: number; n: number }[] = [];
      b.queue.forEach((q, k) => {
        const id = q.type + (q.type === 'unit' ? q.unit : q.type === 'tech' ? q.tech : '');
        const run = runs.at(-1);
        if (run?.id === id) {
          run.last = k;
          run.n++;
        } else runs.push({ q, id, last: k, n: 1 });
      });
      const key = runs.map((r) => `${r.id}×${r.n}`).join(',');
      if (key !== this.queueKey) {
        this.queueKey = key;
        // Cancelling the last of a run takes back what was queued last, leaving the one in progress running.
        queue.innerHTML = runs
          .map((r, k) => `<button class="round small${k < running ? ' on' : ''}" data-cancel="${r.last}" title="${tx.clickToCancel}">${iconOf(r.q)}${k < running ? SWEEP : ''}${r.n > 1 ? `<span class="badge">${r.n}</span>` : ''}</button>`)
          .join('');
      }
      queue.style.display = part('queueSep')!.style.display = b.queue.length ? '' : 'none';
      setText(part('queueCount')!, b.queue.length ? `${tx.queue} · ${b.queue.length}` : '');
      [...queue.children].slice(0, running).forEach((well, k) => sweep(well, b.queue[k]));
    }

    const demolish = part('demolish');
    if (demolish) {
      const armed = this.input.demolishArm.armed(b.id, performance.now() / 1000);
      setHtml(demolish, armed ? tx.demolishAgain(formatCost(game.demolishRefund(b))) : tx.demolish);
      demolish.classList.toggle('armed', armed);
    }

    const c = game.center(b);
    const p = this.renderer.worldToScreen(c.x + b.size / 2, 1.5, c.y);
    const scale = this.uiScale();
    const w = this.el.card.offsetWidth;
    const h = this.el.card.offsetHeight;
    const left = Math.min(this.root.clientWidth - w - 8, Math.max(8, p.x / scale + 30));
    const top = Math.min(this.root.clientHeight - h - 90, Math.max(64, p.y / scale - h / 2));
    this.el.card.style.left = `${left}px`;
    this.el.card.style.top = `${top}px`;
    const notch = p.y / scale - top;
    this.el.card.classList.toggle('notched', left === p.x / scale + 30 && notch > 16 && notch < h - 16);
    this.el.card.style.setProperty('--notch', `${Math.round(notch)}px`);
  }

  private onCardClick(e: MouseEvent): void {
    const button = (e.target as HTMLElement).closest('button');
    const b = this.input.selectedBuilding;
    if (!button || !b) return;
    const { slot, cancel, cancelLevel, demolish, release, move, close, target, priority, socket, page, tree, command } = button.dataset;
    if (close) this.input.selectedBuildingId = -1;
    else if (command === 'use') this.input.useCommand(b);
    else if (command === 'auto') this.game.toggleCommandAuto(b.id);
    else if (tree) this.input.treeOpen = true;
    else if (page) this.input.nextCardPage();
    else if (target) this.game.cycleTargetMode(b.id);
    else if (priority) this.game.togglePriority(b.id);
    else if (socket) this.game.socketRelic(b.id, socket as RelicKind);
    else if (slot) runAction(this.game, b, buildingActions(b)[Number(slot)]);
    else if (move) this.input.startMoving(b);
    else if (cancel) this.game.cancelQueued(b.id, Number(cancel));
    else if (cancelLevel) this.game.cancelLevelUp(b.id);
    else if (release) this.game.releaseGarrison(b.id);
    else if (demolish && confirmDemolish(this.game, this.input.demolishArm, b, performance.now() / 1000)) this.input.selectedBuildingId = -1;
  }

  private tipCost(): Cost | null {
    const [kind, id] = (this.tip ?? '').split(':');
    const moving = this.input.moving ?? (kind === 'move' ? this.input.selectedBuilding : null);
    if (moving) return this.game.moveCost(moving);
    if (kind === 'b') return this.game.buildingCost(id as BuildingKind);
    if (kind === 'u') return this.game.unitCost(id as UnitKind);
    if (kind === 't') return TECHS[id as TechId].cost;
    if (kind === 'up') return this.selectedUpgrade()?.cost ?? null;
    if (kind === 'br') return this.selectedBranch(Number(id))?.cost ?? null;
    return null;
  }

  /** Lines each cost up under its resource in the bar, so a glance shows what is short. */
  private updateCost(cost: Cost | null, short: Resource[]): void {
    const items = cost ? RESOURCES.filter((r) => cost[r]) : [];
    this.el.cost.style.display = items.length ? '' : 'none';
    if (!cost || !items.length) return;
    const centers = items.map((r) => {
      const pill = this.el[`res-${r}`].parentElement!;
      return pill.offsetLeft + pill.offsetWidth / 2;
    });
    const amounts = items.map((r, k) => `<span class="${short.includes(r) ? 'short' : ''}" style="left:${centers[k]}px">−${cost[r]}</span>`);
    setHtml(this.el.cost, `<div class="amounts" style="width:${Math.max(...centers) + 30}px">${amounts.join('')}</div><b>${this.tipTitle()}</b>`);
  }

  private tipTitle(): string {
    const [kind, id] = (this.tip ?? '').split(':');
    const tx = t().hud;
    const b = this.input.selectedBuilding;
    if (this.input.moving || kind === 'move') return tx.move;
    if (kind === 'b') return tx.buildX(t().buildings[id as BuildingKind].name);
    if (kind === 'u') return tx.trainX(t().units[id as UnitKind].name);
    if (kind === 't') return ERA_TECHS.includes(id as TechId) ? t().techs[id as TechId].name : tx.researchX(t().techs[id as TechId].name);
    if (kind === 'up' && b) return tx.upgradeTo(upgradeName(b.kind, this.selectedUpgrade()!));
    if (kind === 'br' && b) return tx.specialiseInto(t().buildings[b.kind].branches![Number(id)].name);
    if (kind === 'ms' && b && b.branch >= 0) return tx.master(t().masteryName(t().buildings[b.kind].branches![b.branch].name));
    return '';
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
    const tx = t().hud;
    const warn = (text: string) => `<div class="warn">${text}</div>`;
    if (kind === 'hero') return `<b>${t().units[id as UnitKind].name}</b><br>${traitList(id as UnitKind)}`;
    if (kind === 'sel') return `<b>${t().units[id as UnitKind].name}</b><br>${tx.selectKind}`;
    if (kind === 'hand') return tx.handHint;
    if (kind === 'mod') return `<b>${t().modifiers[id as WaveModifier].name}</b><br>${t().modifiers[id as WaveModifier].text}`;
    if (kind === 'r') {
      if (id === 'call') return `<b>${tx.callTitle}</b> ${kbd(CALL_KEY)}<br>${tx.callText(CONFIG.callEarlyGoldPerHero, CONFIG.callEarlyGoldPerSecond)}`;
      if (id === 'score') return `<b>${tx.scoreTitle}</b><br>${tx.scoreText(game.coreName())}`;
      if (id === 'core') {
        const loose = game.shardsAtLarge();
        const atLarge = loose.count > 0 ? `<br><span class="warn">${tx.shardsAtLarge(loose.count, loose.amount)}</span>` : '';
        return `<b>${game.coreName()}</b> <kbd>${tx.homeKey}</kbd><br>${tx.coreText}${atLarge}`;
      }
      if (id === 'idle') return `<b>${tx.idleTitle}</b> ${kbd(IDLE_KEY)}<br>${tx.idleText}`;
      if (id === 'relics') return `<b>${tx.relicsTitle}</b><br>${tx.relicsText}`;
      if (id === 'streak') return `<b>${tx.streakTitle}</b><br>${tx.streakText(CONFIG.perfectWaveGold, CONFIG.perfectStreakMax, Math.round(CONFIG.streakCallShare * 100))}`;
      if (id === 'pop') return `<b>${tx.popTitle}</b><br>${tx.popText}`;
      if (id === 'power') return `<b>${tx.powerTitle}</b><br>${tx.powerText(game.coreName())}`;
      const r = id as Resource;
      const tier = RESOURCE_ERA[r] === 1 ? tx.basicResource : tx.rareResource(t().eras[RESOURCE_ERA[r]]);
      const burrows = game.buildings.filter((b) => b.kind === 'burrow' && b.faction === 'keeper' && b.built && !b.dead);
      const unpowered = burrows.filter((b) => !game.isPowered(b)).length;
      const income = r === 'gold' ? `<br>${tx.burrowIncome(burrows.length - unpowered, Math.round(game.goldIncome() * 60), unpowered)}` : '';
      return `<b>${t().resources[r]}</b><br><span class="dim">${tier}</span><br>${t().resourceText[r]}${income}`;
    }
    if (kind === 'spell') {
      if (id === 'mana') return `<b>${tx.manaTitle}</b> ${Math.floor(game.mana)} / ${game.manaCap()}<br>${tx.manaText(game.manaRegen(), game.coreName())}`;
      const slot = Number(id);
      const s = game.loadout()[slot];
      const key = kbd(SPELL_KEYS[slot]);
      if (!s) return `<b>${tx.emptySlot}</b> ${key}<br>${tx.emptySlotText}`;
      const level = game.spellLevel[s];
      const next = CONFIG.spellEmpowerCost[level - 1];
      const empower = next === undefined ? `<br><span class="dim">${tx.fullyEmpowered}</span>` : `<br><span class="dim">${tx.empower(level + 1, formatCost({ souls: next }, game.resources), spellText(s, level + 1))}</span>`;
      const waves = SPELLS[s].cooldownWaves;
      const cost = waves ? tx.spellCostWaves(game.spellStat(s, 'mana'), waves) : tx.spellCost(game.spellStat(s, 'mana'), game.spellStat(s, 'cooldown'));
      const wave = game.spellReadyAt(s);
      const ready = wave ? `<br><span class="lock">${icon('lock')} ${tx.readyAtWave(wave)}</span>` : '';
      return `<b>${t().spells[s]}</b> ${key} ${level > 1 ? tx.level(level) : ''}<br>${spellText(s, level)}<div class="cost">${cost}</div>${ready}${empower}<br><span class="dim">${tx.swapSpell}</span>`;
    }
    if (kind === 'c') {
      const b = this.input.selectedBuilding;
      if (!b) return null;
      const def = BUILDINGS[b.kind];
      const names = t().buildings[b.kind];
      const ch = tx.chips;
      const lines = game.links.filter((l) => l.a === b.id || l.b === b.id);
      const cut = lines.filter((l) => l.hp <= 0).length;
      const { level, max } = levels(game, b);
      const texts: Record<string, string> = {
        about: `<b>${buildingName(game, b)}</b><br>${buildingText(game, b)}`,
        level:
          b.kind === 'heart'
            ? `<b>${ch.eraTitle(ROMAN[level], ROMAN[max], t().eras[level])}</b><br>${ch.eraText}`
            : `<b>${ch.levelTitle(level, max)}</b><br>${level >= max ? ch.fullyUpgraded : def.masteredBy && level === 3 ? ch.masterToFinish : def.branches && level === 2 ? ch.specialiseToFinish : ch.upgradeForStrength}`,
        damage: `<b>${ch.damageTitle}</b><br>${ch.damageText}`,
        range: `<b>${ch.rangeTitle}</b><br>${ch.rangeText(+game.towerRange(b).toFixed(1))}`,
        houses: `<b>${ch.housingTitle}</b><br>${ch.housingText}`,
        heals: `<b>${ch.healingTitle}</b><br>${ch.healingText(game.healRadius(b))}`,
        stock: game.produce(b) ? `<b>${ch.stockTitle}</b><br>${ch.stockText(+(game.farmGrowth(b) * 60).toFixed(1), game.farmCap(b), t().resources[game.produce(b)!].toLowerCase())}` : '',
        power: `<b>${ch.powerTitle}</b><br>${ch.powerText(game.supplyRadius(b), def.relay?.link, lines.length, cut)}`,
        domain: `<b>${ch.domainTitle}</b><br>${ch.domainText(game.supplyRadius(b), lines.length, cut)}`,
        unpowered: `<b>${ch.unpoweredTitle}</b><br>${ch.unpoweredText(b.built, game.coreName())}`,
        garrison: `<b>${ch.seatTitle}</b><br>${ch.seatText(Math.round(CONFIG.unmannedDamageMul * 100))}`,
        priority: `<b>${ch.priorityTitle}</b><br>${ch.priorityText}`,
        rank: `<b>${ch.rankTitle(t().towerRanks[game.towerRank(b)], game.towerRank(b), CONFIG.towerRankXp.length)}</b>${rankLadder(game, b)}<span class="dim">${ch.rankText(Math.round(CONFIG.towerRankDamage * 100), Math.round(CONFIG.towerRankHp * 100), CONFIG.towerRankHpAt.map((r) => t().towerRanks[r]), CONFIG.championTowerXp)}</span>`,
        trait: names.trait ? `<b>${names.trait.name}</b><br>${names.trait.text}${game.towerTrait(b) ? '' : `<br><span class="dim">${tx.traitLocked(t().towerRanks[CONFIG.traitRank])}</span>`}` : '',
        awakening: names.awakening ? `<b>${names.awakening.name}</b><br>${names.awakening.text}${game.towerAwakening(b) ? '' : `<br><span class="dim">${tx.traitLocked(t().towerRanks[CONFIG.awakeningRank])}</span>`}` : '',
        crew: `<b>${ch.crewTitle}</b><br>${ch.crewText(Math.round(CONFIG.mixedCrewMul * 100), CONFIG.crewRankXp)}`,
        target: `<b>${tx.target(tx.targetModes[b.target].name)}</b> ${kbd(TARGET_KEY)}<br>${tx.targetModes[b.target].text}<br><span class="dim">${tx.targetHint}</span>`,
        relic: b.relic ? `<b>${t().relics[b.relic].name}</b><br>${t().relics[b.relic].text}<br><span class="dim">${tx.relicKept}</span>` : '',
        command: commandOf(b) ? `<b>${t().commands[commandOf(b)!].name}</b> ${kbd(COMMAND_KEY)}<br>${t().commands[commandOf(b)!].text}${commandAim(commandOf(b)!) ? `<br>${tx.commandAim}` : ''}<br><span class="dim">${tx.commandCharge(COMMAND.charge)}</span>` : '',
        commandAuto: `<b>${b.commandManual ? tx.commandManual : tx.commandAuto}</b><br>${tx.commandAutoText(COMMAND.autoHeroes)}`,
      };
      return texts[id] ?? null;
    }
    if (kind === 'relic') {
      const relic = t().relics[id as RelicKind];
      return `<b>${relic.name}</b><br>${relic.text}<br><span class="dim">${tx.socketHint}</span>`;
    }
    if (kind === 'credits') return `<b>${tx.credits}</b><br>${tx.creditsText}`;
    if (kind === 'ctl') return id === 'pause' ? `<b>${this.paused ? tx.resume : tx.pause}</b> <kbd>Space</kbd>` : `<b>${tx.speedTitle}</b> ${kbd(SPEED_KEY)}<br>${tx.speedText}`;
    if (kind === 'hub') {
      if (id === 'ask') return `<b>${tx.guide.ask}</b>`;
      if (id === 'controls') return `<b>${tx.guide.controls}</b>`;
      return id === 'side' ? `<b>${tx.guide.title}</b> ${kbd('KeyH')}` : `<b>${tx.menu}</b> <kbd>Esc</kbd>`;
    }
    if (kind === 'menu') {
      if (this.input.trayOpen) return null;
      const s = Number(id);
      return `<b>${t().traySections[s]}</b> ${kbd(MENU_KEYS[s])}<br>${t().trayText[s]} ${t().trayNote}`;
    }
    if (kind === 'tool') {
      return `<b>${tx.walls}</b> ${kbd(WALL_KEY)}<br>${tx.wallText}<div class="cost">${tx.wallCost(formatCost(CONFIG.fortifyCost, have), formatCost(CONFIG.fillCost, have))}</div>`;
    }
    if (kind === 'b') {
      const def = BUILDINGS[id as BuildingKind];
      const names = t().buildings[id as BuildingKind];
      const lock = buildLock(game, id as BuildingKind);
      const power = def.relay ? ` · ${icon('power')} ${tx.powerReach(def.relay.supply, def.relay.link)}` : '';
      const attack = def.attack
        ? `<br><span class="dim">${tx.damageRange(def.attack.damage, def.attack.range)} · ${attackTraits(def.attack).join(' · ')}<br>${counterParts(def.attack).join(' · ')}</span>${names.branches ? `<br><span class="dim">${tx.specialisesInto(names.branches.map((br) => br.name))}</span>` : ''}${names.trait ? `<br><span class="dim">${names.trait.name}: ${names.trait.text} · ${tx.traitLocked(t().towerRanks[CONFIG.traitRank])}</span>` : ''}${names.awakening ? `<br><span class="dim">${names.awakening.name}: ${names.awakening.text} · ${tx.traitLocked(t().towerRanks[CONFIG.awakeningRank])}</span>` : ''}`
        : '';
      return `<b>${names.name}</b><br>${names.text}${attack}<div class="cost">${formatCost(game.buildingCost(id as BuildingKind), have)} · ${icon('time')} ${def.buildTime}s${power}</div>${lock ? warn(lock) : ''}`;
    }
    if (kind === 'br') {
      const b = this.input.selectedBuilding;
      const choice = this.selectedBranch(Number(id));
      if (!b || !choice) return null;
      const text = t().buildings[b.kind].branches![Number(id)];
      const base = BUILDINGS[b.kind].attack;
      const after = base && { ...base, ...choice.attack };
      const lock = choice.era > game.era() ? warn(tx.requiresEra(t().eras[choice.era])) : b.level < 2 ? warn(tx.upgradeFirst) : '';
      const stats = after ? `<br><span class="dim">${tx.damageRange(after.damage, after.range)} · ${attackTraits(after).join(' · ')}</span>` : '';
      return `<b>${BRANCH_ICON[Number(id)]} ${text.name}</b><br>${text.text}${stats}<div class="cost">${formatCost(choice.cost, have)} · ${icon('time')} ${choice.time}s</div>${lock}`;
    }
    if (kind === 'ms') {
      const b = this.input.selectedBuilding;
      if (!b || b.branch < 0) return null;
      const tech = BUILDINGS[b.kind].masteredBy!;
      const text = t().buildings[b.kind].branches![b.branch];
      const mastery = BUILDINGS[b.kind].branches![b.branch].mastery!;
      const lock = mastery.era > game.era() ? warn(tx.requiresEra(t().eras[mastery.era])) : !game.techs.has(tech) ? warn(tx.requiresResearch(t().techs[tech].name)) : '';
      return `<b>${tx.master(t().masteryName(text.name))}</b><br>${text.mastery}<div class="cost">${formatCost(mastery.cost, have)} · ${icon('time')} ${mastery.time}s</div>${lock}`;
    }
    if (kind === 'u') {
      const s = UNIT_STATS[id as UnitKind];
      const era = UNIT_ERA[id as UnitKind] ?? 1;
      const b = this.input.selectedBuilding;
      const unlockedBy = b && !game.trainable(b).includes(id as UnitKind) ? BUILDINGS[b.kind].upgrades?.find((u) => u.trains?.includes(id as UnitKind)) : undefined;
      const lock = b && unlockedBy ? warn(tx.requiresUpgrade(upgradeName(b.kind, unlockedBy))) : era > game.era() ? warn(tx.requiresEra(t().eras[era])) : '';
      const stats = s.damage > 0 ? tx.unitStats(s.hp, s.damage, s.armor, s.range > 2, s.pop) : tx.workerStats(s.hp, s.pop);
      return `<b>${t().units[id as UnitKind].name}</b><br>${t().units[id as UnitKind].text}<br><span class="dim">${stats}</span><div class="cost">${formatCost(game.unitCost(id as UnitKind), have)} · ${icon('time')} ${s.trainTime}s</div>${lock}`;
    }
    if (kind === 'up') {
      const up = this.selectedUpgrade();
      if (!up) return null;
      const lock = up.era > game.era() ? warn(tx.requiresEra(t().eras[up.era])) : '';
      const b = this.input.selectedBuilding!;
      const gains = [
        ...(BUILDINGS[b.kind].attack && !BUILDINGS[b.kind].attack!.swallow ? [tx.gains.damage(Math.round((CONFIG.upgradeDamageMul - 1) * 100))] : []),
        ...(BUILDINGS[b.kind].attack ? [tx.gains.range(CONFIG.upgradeRange)] : []),
        ...(up.trains ? [tx.gains.trains(up.trains.map((u) => t().units[u].name))] : []),
        ...(up.pop ? [tx.gains.housing(up.pop)] : []),
        ...(up.healRadius ? [tx.gains.healReach(up.healRadius)] : []),
        ...(up.healMul ? [tx.gains.healing(Math.round((up.healMul - 1) * 100))] : []),
        ...(up.harvestMul ? [tx.gains.harvest(Math.round((up.harvestMul - 1) * 100))] : []),
        ...(up.goldMul ? [tx.gains.gold(Math.round((up.goldMul - 1) * 100))] : []),
        ...(up.trap?.damage ? [tx.gains.damage(Math.round((up.trap.damage / BUILDINGS[b.kind].trap!.damage - 1) * 100))] : []),
        ...(up.trap?.radius ? [tx.gains.range(up.trap.radius - BUILDINGS[b.kind].trap!.radius)] : []),
        ...(up.trap?.slow ? [tx.gains.slowTime(up.trap.slow)] : []),
        ...(up.trap?.pit ? [tx.gains.rootTime(up.trap.pit.root)] : []),
        tx.gains.hp(Math.round((CONFIG.upgradeHpMul - 1) * 100)),
      ];
      return `<b>${tx.upgradeTo(upgradeName(b.kind, up))}</b><br>${gains.join(', ')}. ${tx.keepsWorking}<div class="cost">${formatCost(up.cost, have)} · ${icon('time')} ${up.time}s</div>${lock}`;
    }
    if (kind === 'move') {
      const b = this.input.selectedBuilding;
      const cost = b ? `<div class="cost">${formatCost(game.moveCost(b), have)}</div>` : '';
      return `<b>${tx.move}</b> ${kbd(MOVE_KEY)}<br>${tx.moveText(Math.round(CONFIG.moveCostShare * 100))}${cost}`;
    }
    if (kind === 'demolish') {
      const b = this.input.selectedBuilding;
      return b ? `<b>${tx.demolish}</b> <kbd>Del</kbd><br>${tx.demolishText(formatCost(game.demolishRefund(b)), Math.round(CONFIG.demolishRefund * 100))}` : null;
    }
    if (kind === 't') {
      const tech = TECHS[id as TechId];
      const why = game.techs.has(id as TechId) ? null : researchLock(game, id as TechId);
      const lock = why ? warn(why) : '';
      return `<b>${t().techs[id as TechId].name}</b><br>${t().techs[id as TechId].text}<div class="cost">${formatCost(tech.cost, have)} · ${icon('time')} ${tech.time}s</div>${lock}`;
    }
    return null;
  }

  /** `elapsed`: percent of the wait for the next wave that has passed, as the ring in the status bar shows it. */
  private updateScout(game: Game, elapsed: number): void {
    const w = game.waves!;
    const shown = this.scoutOpen || this.scoutHover;
    this.el.scout.style.display = shown ? '' : 'none';
    this.el.status.classList.toggle('open', shown);
    if (!shown) return;
    const tx = t().hud;
    const next = w.next;
    const marching = w.sent > 0 && !w.resting(game);
    setText(this.el.scoutWave, tx.nextWave(next.number));
    setText(this.el.scoutTime, marching ? tx.whenCleared : tx.nextIn(formatTime(w.nextAt - game.time)));
    setHtml(this.el.scoutWhen, marching ? `${icon('time')} ${tx.nextAfterCleared(CONFIG.waveBreak, formatTime(w.nextAt - game.time))}` : '');
    this.el.scoutWhen.style.display = marching ? '' : 'none';
    setAttr(this.el.scoutFill, 'style', `width:${elapsed}%`);
    setHtml(this.el.callNow, `${tx.callNow} · ${resIcon('gold')}<b>+${w.callBonus(game)}</b>`);
    const now = performance.now() / 1000;
    if (now - this.scoutBuiltAt < SCOUT_REFRESH) return;
    this.scoutBuiltAt = now;
    const notable = HINT_PRIORITY.find((k) => next.groups.some((g) => g.kind === k));
    const leaders = next.champions.map((c) => `<div class="hero boss"><span class="round tiny">${UNIT_ICON[CHAMPIONS[c].kind]}</span>${t().champions[c].name}<span class="c">${icon('champion')}</span></div>`).join('');
    const heroes = next.groups
      .map((g) => {
        const breach = g.kind === notable && UNIT_STATS[g.kind].breach ? ` · ${icon('core')}-${UNIT_STATS[g.kind].breach}` : '';
        return `<div class="hero${g.kind === notable ? ' notable' : ''}"><span class="round tiny">${UNIT_ICON[g.kind]}</span>${t().units[g.kind].name}${UNIT_STATS[g.kind].immune?.length ? ` <span data-tip="hero:${g.kind}">${immunityMark(g.kind)}</span>` : ''}<span class="c">×${g.count}${breach}</span></div>`;
      })
      .join('');
    const banner = next.champions
      .map((c) => {
        const text = t().champions[c];
        return `<div class="champ"><small>${icon('champion')} ${tx.champion}</small><b>${UNIT_ICON[CHAMPIONS[c].kind]} ${text.name}</b>${text.trait ? `<span>${text.trait}</span>` : ''}<span>${text.buff}</span><span>${text.ability}</span><span>${icon('relic')} ${tx.championRelic}</span><span>${tx.bounty} ${resIcon('souls')}<b>${tx.souls(CONFIG.championBounty)}</b></span></div>`;
      })
      .join('');
    const hint = notable && t().counterHints[notable] ? `<div class="counter">${icon('hint')} ${t().counterHints[notable]}</div>` : '';
    const chips = [...next.modifiers.map(modifierChip), ...next.groups.filter((g) => heroTraits(g.kind).length).map((g) => heroChip(g.kind))];
    const mods = chips.length ? `<div class="mods">${chips.join('')}</div>` : '';
    const warnings = waveWarnings(game, next).map((x) => `<div class="counter warn">${icon('hint')} ${warningText(game, next, x)}</div>`).join('');
    const hp = Math.round((next.hpMul - 1) * 100);
    const tough = hp !== 0 ? `<div class="counter">${tx.tougher(hp)}</div>` : '';
    setHtml(this.el.scoutBody, `${mods}${warnings}${tough}<div class="heroes">${leaders}${heroes}</div>${hint}${banner}`);
  }

  private describeHover(game: Game): string {
    const tx = t().hud;
    if (this.input.placing) {
      const name = t().buildings[this.input.placing].name;
      const moving = this.input.moving;
      const cost = moving ? ` · ${formatCost(game.moveCost(moving), game.resources)}` : '';
      return `${this.input.placementProblem ? `<span class="warn">${this.input.placementProblem}</span>` : tx.placeHint(!!moving, name)}${cost}`;
    }
    const { unit, building, tile } = this.input.hover;
    if (unit) {
      const name = unitName(unit);
      const hp = tx.hpShort(...wholeHp(unit.hp, unit.maxHp));
      const champ = unit.champion && t().champions[unit.champion];
      if (unit.faction === 'hero')
        return `<b>${name}</b> · ${champ ? `${tx.championTag} · ${[champ.trait, champ.buff, champ.ability].filter(Boolean).join(' ')} · ` : `${tx.heroTag} · `}${hp} · ${unit.burrowed ? tx.underground : unit.stance === 'aggressive' ? tx.raiding : tx.guarding}${isCrowded(game, unit) ? ` · ${tx.crowded}` : ''}${heroTraits(unit.kind).length ? ` · ${traitList(unit.kind)}` : ''}`;
      const activity = t().activities[unit.activity];
      if (unit.kind === 'digling') {
        const cargo = RESOURCES.filter((r) => unit.cargo[r] > 0).map((r) => `${resIcon(r)}${Math.floor(unit.cargo[r])}`);
        if (unit.relic) cargo.push(`${icon('relic')}${t().relics[unit.relic].name}`);
        return `<b>${name}</b> · ${hp} · ${activity}${cargo.length ? ` · ${tx.carrying(cargo.join(' '))}` : ''}`;
      }
      return `<b>${name}</b> · ${hp} · ${activity} · ${t().stances[unit.stance]}${unit.retreat ? ` · ${tx.retreatsWhenHurt}` : ''}`;
    }
    if (building) {
      const def = BUILDINGS[building.kind];
      const state = building.built
        ? tx.hpShort(...wholeHp(building.hp, building.maxHp))
        : building.ruined
          ? tx.ruinProgress(Math.floor((100 * building.hp) / building.maxHp))
          : tx.buildingProgress(Math.floor((100 * building.progress) / def.buildTime));
      return `<b>${building.kind === 'heart' ? game.coreName() : t().buildings[building.kind].name}</b>${building.faction === 'hero' ? ` · ${tx.heroes}` : ''} · ${state}`;
    }
    if (tile < 0) return '';
    let text = t().tiles[game.grid.tiles[tile] as Tile];
    if (game.grid.marked[tile]) text += tx.marked;
    if (game.chokePoints().has(tile)) text += tx.chokePoint;
    return text;
  }
}
