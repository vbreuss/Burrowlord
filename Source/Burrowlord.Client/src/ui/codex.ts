import { t } from '../i18n';
import { BUILDINGS, CHAMPIONS, CONFIG, KEEPER_BUILDINGS, RESOURCE_ERA, SPELL_KINDS, SPELLS, TOWER_COMMANDS, UNIT_STATS, type TowerAttack } from '../sim/config';
import { heroTraits, towerCounters, type CounterTarget } from '../sim/counters';
import type { Game } from '../sim/game';
import type { ObjectiveId } from '../sim/objectives';
import { TIPS, type NudgeId } from '../sim/tips';
import { RELIC_KINDS, RESOURCES, type Building, type BuildingKind, type ChampionId, type Immunity, type Tile, type Unit, type UnitKind, type WaveModifier } from '../sim/types';
import { icon } from './icons';
import { attackTraits, BUILDING_ICON, counterParts, formatCost, MODIFIER_COLORS, RESOURCE_COLORS, SPELL_ICON, spellText, traitList, UNIT_ICON } from './text';

export type CodexChapter = 'basics' | 'heroes' | 'champions' | 'modifiers' | 'towers' | 'traps' | 'buildings' | 'creatures' | 'spells' | 'statuses' | 'ground' | 'atlas' | 'journal';

/** The chapters in the order the Grimoire lists them; the Counter Atlas and the Journal are a single page each. */
export const CODEX_CHAPTERS: CodexChapter[] = ['basics', 'heroes', 'champions', 'modifiers', 'towers', 'traps', 'buildings', 'creatures', 'spells', 'statuses', 'ground', 'atlas', 'journal'];

export interface CodexEntry {
  id: string;
  chapter: CodexChapter;
  name: string;
  icon: string;
  /** Heroes and champions stay sealed until the player has met them, so the book does not spoil what is to come. */
  sealable?: boolean;
  body(game: Game): string;
}

/** The page each goal's "Read more" opens. */
export const STEP_ENTRY: Record<ObjectiveId, string> = {
  dig: 'how:2',
  burrow: 'b:burrow',
  gnasher: 'u:gnasher',
  tower: 'b:bonetower',
  wave: 'how:4',
  spell: 'spell:snare',
  economy: 'b:farm',
  brazier: 'b:relay',
  hextower: 'b:hextower',
  call: 'rule:call',
  era: 'b:heart',
};

const HEROES = (Object.keys(UNIT_STATS) as UnitKind[]).filter((k) => UNIT_STATS[k].faction === 'hero');
const CREATURES = (Object.keys(UNIT_STATS) as UnitKind[]).filter((k) => UNIT_STATS[k].faction === 'keeper');
const TOWERS = KEEPER_BUILDINGS.filter((k) => BUILDINGS[k].attack && !BUILDINGS[k].trap);
const TRAPS = KEEPER_BUILDINGS.filter((k) => BUILDINGS[k].trap);
const OTHER_BUILDINGS: BuildingKind[] = ['heart', ...KEEPER_BUILDINGS.filter((k) => !TOWERS.includes(k) && !TRAPS.includes(k)), 'portal'];
const MODIFIERS: WaveModifier[] = ['armored', 'warded', 'unslowable', 'regenerating', 'hasted', 'shielded', 'purified'];
const GLOSSARY = ['slow', 'root', 'fire', 'tarred', 'stun', 'wet', 'poison', 'grounded', 'blind', 'mark', 'exposed', 'fear', 'acid', 'shaken', 'unveiled', 'hushed'] as const;
type Glossed = (typeof GLOSSARY)[number];

/** Which part of a tower's attack or a trap puts each status on a hero, so a status page can name its sources. */
const CAUSES: Partial<Record<Glossed, string[]>> = {
  slow: ['slow'],
  root: ['root', 'pit'],
  fire: ['ignite'],
  tarred: ['tar'],
  stun: ['stun', 'siegeStun', 'quake'],
  wet: ['wet'],
  poison: ['poison'],
  grounded: ['ground'],
  blind: ['blind'],
  mark: ['mark'],
  fear: ['fear'],
  acid: ['acid'],
};

/** The statuses a tower's attack relies on, which a hero immune to them shrugs off. */
const ATTACK_IMMUNITY: [keyof TowerAttack, Immunity][] = [
  ['ignite', 'fire'],
  ['poison', 'poison'],
  ['stun', 'stun'],
  ['root', 'root'],
  ['fear', 'fear'],
  ['ground', 'ground'],
];

const RULES = ['power', 'pop', 'mana', 'crew', 'walls', 'call', 'idle', 'relics', 'score'] as const;

export type Verdict = 'strong' | 'weak' | 'cantHit' | 'even';

/** How a tower fares against a hero kind, from the traits the HUD already counters by, and the traits that decide it. */
export function verdict(tower: BuildingKind, hero: UnitKind): { verdict: Verdict; traits: string[] } {
  const attack = BUILDINGS[tower].attack!;
  const c = towerCounters(attack);
  const traits = heroTraits(hero);
  const tx = t().hud;
  const named = (list: CounterTarget[]) => list.filter((x) => (traits as CounterTarget[]).includes(x)).map((x) => tx.heroTraits[x]);
  const cantHit = named(c.cantHit);
  if (cantHit.length) return { verdict: 'cantHit', traits: cantHit };
  const strong = named(c.strong);
  if (strong.length) return { verdict: 'strong', traits: strong };
  const immune = ATTACK_IMMUNITY.filter(([key, status]) => attack[key] && UNIT_STATS[hero].immune?.includes(status)).map(([, status]) => tx.immuneTo(tx.immunities[status] ?? status));
  const weak = [...named(c.weak), ...immune];
  return weak.length ? { verdict: 'weak', traits: weak } : { verdict: 'even', traits: [] };
}

/**
 * One level-1 shot of the tower at one hero of the kind, manned and empty, as `Game.towerDamage` and `Game.mitigate` work it out; the crew's own hits,
 * links, ranks, research, auras and statuses are left out, so these are the least the tower does.
 */
export function shotSteps(tower: BuildingKind, hero: UnitKind): { label: string; manned: string; empty: string }[] {
  const a = BUILDINGS[tower].attack!;
  const s = UNIT_STATS[hero];
  const tx = t().hud.codex.explain;
  const round = (n: number) => String(+n.toFixed(1));
  const flyer = s.flying ? (a.flyerMul ?? 1) : 1;
  const raw = [1, CONFIG.unmannedDamageMul].map((crew) => a.damage * flyer * crew);
  const immune = a.magic ? s.spellproof : s.ethereal;
  const hit = raw.map((r) => (immune ? 0 : a.magic ? r * (1 - (s.ward ?? 0)) : Math.max(1, r - s.armor)));
  const loose = s.skirmish && (a.splash || a.chain || a.pierce || a.cone || a.aura) ? 1 - s.skirmish : 1;
  const landed = hit.map((h) => h * loose);
  const shots = landed.map((h) => (h > 0 ? Math.ceil(s.hp / h) : Infinity));
  const count = (n: number, f: (n: number) => string) => (Number.isFinite(n) ? f(n) : '—');
  const row = (label: string, [manned, empty]: string[]) => ({ label, manned, empty });
  return [
    row(tx.base, [round(a.damage), round(a.damage)]),
    ...(flyer !== 1 ? [row(tx.flyer(flyer), raw.map((r, k) => round(r / [1, CONFIG.unmannedDamageMul][k])))] : []),
    row(tx.crew(Math.round(CONFIG.unmannedDamageMul * 100)), raw.map(round)),
    row(a.magic ? tx.ward(Math.round((s.ward ?? 0) * 100)) : tx.armor(s.armor), hit.map(round)),
    ...(loose !== 1 ? [row(tx.loose(Math.round(s.skirmish! * 100)), landed.map(round))] : []),
    row(tx.shots(s.hp), shots.map((n) => count(n, String))),
    row(tx.seconds(a.cooldown), shots.map((n) => count(n, (k) => round(k * a.cooldown)))),
  ];
}

const VERDICT_MARK: Record<Verdict, string> = { strong: '★', weak: '◐', cantHit: '✕', even: '·' };

/** Every attack a building can have: its own and those of its specialisations and masteries. */
function attacksOf(kind: BuildingKind): object[] {
  const def = BUILDINGS[kind];
  return [def.attack, def.trap, ...(def.branches ?? []).flatMap((b) => [b.attack, b.mastery?.attack])].filter((a): a is NonNullable<typeof a> => !!a);
}

const chip = (id: string, label: string) => `<a class="chip" data-entry="${id}">${label}</a>`;
const section = (title: string, html: string) => (html ? `<h4>${title}</h4>${html}` : '');
const para = (text: string | undefined, cls = '') => (text ? `<p${cls ? ` class="${cls}"` : ''}>${text}</p>` : '');

function heroBody(kind: UnitKind): string {
  const s = UNIT_STATS[kind];
  const tx = t().hud.codex;
  const by = (v: Verdict) => TOWERS.filter((tw) => verdict(tw, kind).verdict === v).map((tw) => chip(`b:${tw}`, `${BUILDING_ICON[tw]} ${t().buildings[tw].name}`)).join('');
  const hint = t().counterHints[kind];
  return (
    para(t().units[kind].text) +
    para(tx.heroStats(s.hp, s.damage, s.armor, s.speed), 'stats') +
    para(traitList(kind), 'traits') +
    (hint ? para(`${icon('hint')} ${hint}`, 'hint') : '') +
    section(tx.strongHere, by('strong') && `<div class="chips">${by('strong')}</div>`) +
    section(tx.cantHitHere, by('cantHit') && `<div class="chips">${by('cantHit')}</div>`) +
    section(tx.weakHere, by('weak') && `<div class="chips">${by('weak')}</div>`)
  );
}

function buildingBody(game: Game, kind: BuildingKind): string {
  const def = BUILDINGS[kind];
  const names = t().buildings[kind];
  const tx = t().hud;
  const lock = def.era > 1 ? tx.requiresEra(t().eras[def.era]) : def.requires ? tx.requiresResearch(t().techs[def.requires].name) : def.unlockWave && !game.waveSent(def.unlockWave) ? tx.unlocksWithWave(def.unlockWave) : '';
  const cost = kind === 'heart' || kind === 'portal' ? '' : `${formatCost(game.buildingCost(kind), game.resources)} · ${icon('time')} ${def.buildTime}s`;
  const attack = def.attack ? para(`${tx.damageRange(def.attack.damage, def.attack.range)} · ${attackTraits(def.attack).join(' · ')}`, 'stats') + para(counterParts(def.attack).join('<br>'), 'traits') : '';
  const power = def.relay ? para(`${icon('power')} ${tx.powerReach(def.relay.supply, def.relay.link)}`, 'stats') : '';
  const branches = (names.branches ?? []).map((b) => `<p><b>${b.name}</b> · ${b.text}${b.mastery ? `<br><span class="dim">${t().masteryName(b.name)}: ${b.mastery}</span>` : ''}</p>`).join('');
  const extras = [names.trait, names.awakening].filter((x) => !!x).map((x) => `<p><b>${x!.name}</b> · ${x!.text}</p>`).join('');
  const upgrades = names.upgrades?.length ? para(names.upgrades.join(' → '), 'dim') : '';
  const command = TOWER_COMMANDS[kind] ? para(`<b>${t().commands[TOWER_COMMANDS[kind]!].name}</b> · ${t().commands[TOWER_COMMANDS[kind]!].text}`) : '';
  const text = kind === 'heart' ? tx.coreText : names.text;
  return para(text) + attack + power + (cost ? para(cost, 'stats') : '') + (lock ? para(lock, 'dim') : '') + upgrades + section(t().hud.codex.grows, branches + extras + command);
}

function creatureBody(game: Game, kind: UnitKind): string {
  const s = UNIT_STATS[kind];
  const tx = t().hud;
  const stats = s.damage > 0 ? tx.unitStats(s.hp, s.damage, s.armor, s.range > 2, s.pop) : tx.workerStats(s.hp, s.pop);
  const cost = kind === 'skeleton' ? '' : `${formatCost(game.unitCost(kind), game.resources)} · ${icon('time')} ${s.trainTime}s`;
  return para(t().units[kind].text) + para(stats, 'stats') + (cost ? para(cost, 'stats') : '');
}

function spellBody(kind: (typeof SPELL_KINDS)[number]): string {
  const s = SPELLS[kind];
  const tx = t().hud;
  const levels = [1, 2, 3]
    .map((level) => {
      const cost = s.cooldownWaves ? tx.spellCostWaves(s.mana[level - 1], s.cooldownWaves) : tx.spellCost(s.mana[level - 1], s.cooldown[level - 1]);
      return `<h4>${tx.level(level)}</h4><p>${spellText(kind, level)}</p><p class="stats">${cost}</p>`;
    })
    .join('');
  return (s.era > 1 ? para(tx.requiresEra(t().eras[s.era]), 'dim') : '') + levels;
}

function championBody(id: ChampionId): string {
  const c = t().champions[id];
  const kind = CHAMPIONS[id].kind;
  return para(`${t().hud.codex.champion}: ${chip(`u:${kind}`, `${UNIT_ICON[kind]} ${t().units[kind].name}`)}`) + para(c.trait) + para(c.buff) + para(c.ability) + para(`${icon('relic')} ${t().hud.championRelic}`, 'dim');
}

function statusBody(status: Glossed): string {
  const keys = CAUSES[status] ?? [];
  const sources = KEEPER_BUILDINGS.filter((k) => attacksOf(k).some((a) => keys.some((key) => key in a && (a as Record<string, unknown>)[key])));
  const chips = sources.map((k) => chip(`b:${k}`, `${BUILDING_ICON[k]} ${t().buildings[k].name}`)).join('');
  return para(t().statuses[status].text) + (chips ? `<div class="chips">${chips}</div>` : '');
}

function ruleEntry(rule: (typeof RULES)[number]): Pick<CodexEntry, 'name' | 'body'> {
  const tx = t().hud;
  const ch = tx.chips;
  switch (rule) {
    case 'power':
      return { name: tx.powerTitle, body: (g) => para(tx.powerText(g.coreName())) };
    case 'pop':
      return { name: tx.popTitle, body: () => para(tx.popText) };
    case 'mana':
      return { name: tx.manaTitle, body: (g) => para(tx.manaText(g.manaRegen(), g.coreName())) };
    case 'crew':
      return { name: ch.crewTitle, body: () => para(ch.seatText(Math.round(CONFIG.unmannedDamageMul * 100))) + para(ch.crewText(Math.round(CONFIG.mixedCrewMul * 100), CONFIG.crewRankXp)) };
    case 'walls':
      return { name: tx.walls, body: () => para(tx.wallText) };
    case 'call':
      return { name: tx.callTitle, body: () => para(tx.callText(CONFIG.callEarlyGoldPerHero, CONFIG.callEarlyGoldPerSecond)) };
    case 'idle':
      return { name: tx.idleTitle, body: () => para(tx.idleText) };
    case 'relics':
      return { name: tx.relicsTitle, body: () => para(tx.relicsText) };
    case 'score':
      return { name: tx.scoreTitle, body: (g) => para(tx.scoreText(g.coreName())) };
  }
}

/** Every page of the Grimoire in the current language, chapter by chapter. */
export function codexEntries(): CodexEntry[] {
  const tx = t();
  const res = (r: (typeof RESOURCES)[number]) => `<i class="ri" style="color:${RESOURCE_COLORS[r]}">${icon(r)}</i>`;
  return [
    ...tx.hud.how.map(([title, text], k) => ({ id: `how:${k}`, chapter: 'basics' as const, name: title, icon: icon('core'), body: () => para(text) })),
    ...RULES.map((rule) => ({ id: `rule:${rule}`, chapter: 'basics' as const, icon: icon('hint'), ...ruleEntry(rule) })),
    ...RESOURCES.map((r) => ({ id: `res:${r}`, chapter: 'basics' as const, name: tx.resources[r], icon: res(r), body: () => para(RESOURCE_ERA[r] === 1 ? tx.hud.basicResource : tx.hud.rareResource(tx.eras[RESOURCE_ERA[r]]), 'dim') + para(tx.resourceText[r]) })),
    ...HEROES.map((k) => ({ id: `u:${k}`, chapter: 'heroes' as const, name: tx.units[k].name, icon: UNIT_ICON[k], sealable: true, body: () => heroBody(k) })),
    ...(Object.keys(CHAMPIONS) as ChampionId[]).map((c) => ({ id: `champ:${c}`, chapter: 'champions' as const, name: tx.champions[c].name, icon: icon('champion'), sealable: true, body: () => championBody(c) })),
    ...RELIC_KINDS.map((r) => ({ id: `relic:${r}`, chapter: 'champions' as const, name: tx.relics[r].name, icon: icon('relic'), body: () => para(tx.relics[r].text) + para(tx.hud.relicsText, 'dim') })),
    ...MODIFIERS.map((m) => ({ id: `mod:${m}`, chapter: 'modifiers' as const, name: tx.modifiers[m].name, icon: `<i style="color:${MODIFIER_COLORS[m]}">${icon(m)}</i>`, body: () => para(tx.modifiers[m].text) })),
    ...TOWERS.map((k) => ({ id: `b:${k}`, chapter: 'towers' as const, name: tx.buildings[k].name, icon: BUILDING_ICON[k], body: (g: Game) => buildingBody(g, k) })),
    ...TRAPS.map((k) => ({ id: `b:${k}`, chapter: 'traps' as const, name: tx.buildings[k].name, icon: BUILDING_ICON[k], body: (g: Game) => buildingBody(g, k) })),
    ...OTHER_BUILDINGS.map((k) => ({ id: `b:${k}`, chapter: 'buildings' as const, name: tx.buildings[k].name, icon: BUILDING_ICON[k] ?? icon('core'), body: (g: Game) => buildingBody(g, k) })),
    ...CREATURES.map((k) => ({ id: `u:${k}`, chapter: 'creatures' as const, name: tx.units[k].name, icon: UNIT_ICON[k], body: (g: Game) => creatureBody(g, k) })),
    ...SPELL_KINDS.map((k) => ({ id: `spell:${k}`, chapter: 'spells' as const, name: tx.spells[k], icon: SPELL_ICON[k], body: () => spellBody(k) })),
    ...GLOSSARY.map((s) => ({ id: `status:${s}`, chapter: 'statuses' as const, name: tx.statuses[s].name, icon: icon('hint'), body: () => statusBody(s) })),
    ...(Object.entries(tx.tiles) as [string, string][]).map(([tile, text]) => {
      const [name, ...rest] = text.split(' · ');
      return { id: `tile:${tile}`, chapter: 'ground' as const, name, icon: icon('map'), body: () => para(rest.join(' · ') || name) };
    }),
  ];
}

/** The page about what a HUD element's `data-tip` names, if the Grimoire has one. */
export function entryForTip(tip: string, game: Game, selected: Building | null): string | null {
  const [kind, id] = tip.split(':');
  if (kind === 'b') return `b:${id}`;
  if (kind === 'hero' || kind === 'sel' || kind === 'u') return `u:${id}`;
  if (kind === 'mod') return `mod:${id}`;
  if (kind === 'relic') return `relic:${id}`;
  if (kind === 'tool') return 'rule:walls';
  if (kind === 'spell') {
    if (id === 'mana') return 'rule:mana';
    const spell = game.loadout()[Number(id)];
    return spell ? `spell:${spell}` : null;
  }
  if (kind === 'r') {
    if (id === 'core') return 'b:heart';
    if ((RULES as readonly string[]).includes(id)) return `rule:${id}`;
    return (RESOURCES as readonly string[]).includes(id) ? `res:${id}` : null;
  }
  if (kind === 'c' && id === 'garrison') return 'rule:crew';
  if (['c', 'up', 'br', 'ms', 'move', 'demolish'].includes(kind) && selected) return `b:${selected.kind}`;
  return null;
}

/** The page about what lies under the pointer on the map. */
export function entryForPick(pick: { unit: Unit | null; building: Building | null; tile: number }, game: Game): string | null {
  if (pick.unit) return pick.unit.champion ? `champ:${pick.unit.champion}` : `u:${pick.unit.kind}`;
  if (pick.building) return `b:${pick.building.kind}`;
  return pick.tile >= 0 ? `tile:${game.grid.tiles[pick.tile] as Tile}` : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Turns the first mention of every other page's name in the text of `root` into a link to it. */
function linkify(root: HTMLElement, names: Map<string, string>, self: string): void {
  if (!names.size) return;
  // An English plural still names the page: "Burrows" links to the Burrow.
  const re = new RegExp(`(?<!\\p{L})(${[...names.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(e?s)?(?!\\p{L})`, 'u');
  const used = new Set<string>([self]);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    if (node.parentElement?.closest('a, button, kbd, h3, h4, .chips')) continue;
    let rest = node.data;
    const out = document.createDocumentFragment();
    let changed = false;
    for (let m = re.exec(rest); m; m = re.exec(rest)) {
      const id = names.get(m[1])!;
      const end = m.index + m[0].length;
      if (used.has(id)) {
        out.append(rest.slice(0, end));
      } else {
        used.add(id);
        changed = true;
        const a = document.createElement('a');
        a.dataset.entry = id;
        a.textContent = m[0];
        out.append(rest.slice(0, m.index), a);
      }
      rest = rest.slice(end);
    }
    if (!changed) continue;
    out.append(rest);
    node.replaceWith(out);
  }
}

/** localStorage key: the heroes and champions the player has met, whose pages are open. */
const MET_KEY = 'burrowlord.met';

/**
 * The Grimoire: the whole game as a book, opened from the Field Guide, with F1 at whatever the pointer rests on, or from a goal's "Read more".
 * Every page is written from the game's own numbers and texts, so it never goes stale.
 */
export class Codex {
  readonly el = document.createElement('div');
  private entries: CodexEntry[] = [];
  private page = 'how:0';
  private trail: string[] = [];
  private query = '';
  private showSealed = false;
  private atlasPick = '';
  private readonly met = new Set<string>(JSON.parse(localStorage.getItem(MET_KEY) ?? '[]') as string[]);

  constructor(
    private readonly ctx: {
      game: () => Game;
      tipsSeen: () => ReadonlySet<string>;
      close: () => void;
    },
  ) {
    this.el.id = 'codex';
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('pointerover', (e) => this.preview((e.target as Element).closest<HTMLElement>('article [data-entry]')));
    this.el.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      if (target.dataset.codex === 'search') {
        this.query = target.value;
        this.renderNav();
      }
    });
    this.el.addEventListener('change', (e) => {
      const target = e.target as HTMLInputElement;
      if (target.dataset.codex !== 'sealed') return;
      this.showSealed = target.checked;
      this.render();
    });
  }

  has(id: string): boolean {
    return this.all().some((e) => e.id === id) || CODEX_CHAPTERS.includes(id as CodexChapter);
  }

  /** Remembers every hero and champion on the field, so their pages open. */
  meet(game: Game): void {
    const before = this.met.size;
    for (const h of game.heroes()) {
      this.met.add(`u:${h.kind}`);
      if (h.champion) this.met.add(`champ:${h.champion}`);
    }
    if (this.met.size !== before) localStorage.setItem(MET_KEY, JSON.stringify([...this.met]));
  }

  /** Opens the book at a page or chapter, or where it was left. */
  open(id?: string): void {
    this.entries = codexEntries();
    if (id && id !== this.page) this.trail = [];
    if (id) this.page = id;
    this.query = '';
    this.render();
  }

  /** Pages whose name or text holds the query, names first. */
  search(query: string): CodexEntry[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const game = this.ctx.game();
    const open = this.all().filter((e) => !this.sealed(e));
    const byName = open.filter((e) => e.name.toLowerCase().includes(q));
    const byText = open.filter((e) => !byName.includes(e) && e.body(game).replace(/<[^>]+>/g, '').toLowerCase().includes(q));
    return [...byName, ...byText];
  }

  private all(): CodexEntry[] {
    if (!this.entries.length) this.entries = codexEntries();
    return this.entries;
  }

  private sealed(e: CodexEntry): boolean {
    return !!e.sealable && !this.showSealed && !this.met.has(e.id);
  }

  private go(id: string): void {
    if (id === this.page) return;
    this.trail.push(this.page);
    this.page = id;
    this.atlasPick = '';
    this.render();
  }

  private onClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    if (target === this.el || target.closest('[data-codex="close"]')) return this.ctx.close();
    if (target.closest('[data-codex="back"]')) {
      const prev = this.trail.pop();
      if (prev) {
        this.page = prev;
        this.render();
      }
      return;
    }
    const cell = target.closest<HTMLElement>('[data-cell]');
    if (cell) {
      this.atlasPick = cell.dataset.cell!;
      return this.render();
    }
    const link = target.closest<HTMLElement>('[data-entry], [data-chapter]');
    if (link) this.go(link.dataset.entry ?? link.dataset.chapter!);
  }

  /** A glimpse of the page a link in the text leads to, under the link, so reading on does not mean leaving the page. */
  private preview(link: HTMLElement | null): void {
    const box = this.el.querySelector<HTMLElement>('.preview');
    const entry = link && this.all().find((e) => e.id === link.dataset.entry);
    if (!box) return;
    if (!link || !entry || this.sealed(entry)) {
      box.style.display = 'none';
      return;
    }
    const first = /<p[^>]*>([\s\S]*?)<\/p>/.exec(entry.body(this.ctx.game()))?.[1] ?? '';
    box.innerHTML = `<b>${entry.icon} ${entry.name}</b><p>${first}</p><small>${t().hud.codex.chapters[entry.chapter]}</small>`;
    box.style.display = 'block';
    box.style.left = `${Math.max(0, Math.min(link.offsetLeft, box.offsetParent!.clientWidth - box.offsetWidth - 12))}px`;
    box.style.top = `${link.offsetTop + link.offsetHeight + 6}px`;
  }

  private chapterOf(id: string): CodexChapter {
    return CODEX_CHAPTERS.includes(id as CodexChapter) ? (id as CodexChapter) : (this.all().find((e) => e.id === id)?.chapter ?? 'basics');
  }

  private render(): void {
    const tx = t().hud.codex;
    this.el.innerHTML = `<div class="book plaque">
      <header><h2>${icon('journal')} ${tx.title}</h2><input type="search" data-codex="search" placeholder="${tx.search}" value=""><label class="sealed"><input type="checkbox" data-codex="sealed"${this.showSealed ? ' checked' : ''}> ${tx.showSealed}</label><button class="btn" data-codex="close">${tx.close} <kbd>Esc</kbd></button></header>
      <nav data-codex="nav"></nav>
      <article data-codex="page"></article>
    </div>`;
    this.renderNav();
    this.renderPage();
  }

  private renderNav(): void {
    const nav = this.el.querySelector<HTMLElement>('[data-codex="nav"]')!;
    const tx = t().hud.codex;
    const item = (e: CodexEntry) => {
      const sealed = this.sealed(e);
      return `<a class="item${e.id === this.page ? ' on' : ''}${sealed ? ' sealed' : ''}" data-entry="${e.id}">${sealed ? icon('lock') : e.icon}<span>${sealed ? tx.sealed : e.name}</span></a>`;
    };
    if (this.query.trim()) {
      const found = this.search(this.query);
      nav.innerHTML = found.length ? found.map(item).join('') : `<p class="dim">${t().hud.guide.noResults}</p>`;
      return;
    }
    const current = this.chapterOf(this.page);
    nav.innerHTML = CODEX_CHAPTERS.map((c) => {
      const list = this.all().filter((e) => e.chapter === c);
      const open = list.filter((e) => !this.sealed(e)).length;
      const count = list.length ? `<small>${open}/${list.length}</small>` : '';
      const items = c === current ? list.map(item).join('') : '';
      return `<a class="chapter${c === current ? ' on' : ''}" data-chapter="${c}">${tx.chapters[c]}${count}</a>${items}`;
    }).join('');
  }

  private renderPage(): void {
    const article = this.el.querySelector<HTMLElement>('[data-codex="page"]')!;
    const tx = t().hud.codex;
    const game = this.ctx.game();
    const back = this.trail.length ? `<button class="btn" data-codex="back">‹ ${tx.back}</button>` : '';
    const chapter = this.chapterOf(this.page);
    const entry = this.all().find((e) => e.id === this.page);
    let title: string;
    let body: string;
    if (this.page === 'atlas') [title, body] = [tx.chapters.atlas, this.atlas()];
    else if (this.page === 'journal') [title, body] = [tx.chapters.journal, this.journal()];
    else if (!entry) {
      const list = this.all().filter((e) => e.chapter === chapter);
      [title, body] = [tx.chapters[chapter], `<div class="chips">${list.map((e) => (this.sealed(e) ? `<span class="chip sealed">${icon('lock')} ${tx.sealed}</span>` : chip(e.id, `${e.icon} ${e.name}`))).join('')}</div>`];
    } else if (this.sealed(entry)) [title, body] = [`${icon('lock')} ${tx.sealed}`, para(tx.sealedText)];
    else [title, body] = [`${entry.icon} ${entry.name}`, entry.body(game)];
    article.innerHTML = `<div class="preview"></div><div class="crumb">${back}<span>${tx.chapters[chapter]}</span></div><h3>${title}</h3><div class="body">${body}</div>`;
    const names = new Map(this.all().filter((e) => !this.sealed(e)).map((e) => [e.name, e.id]));
    linkify(article.querySelector('.body')!, names, this.page);
  }

  /** Every tower against every hero met so far, a mark in each square, and why for the square last clicked. */
  private atlas(): string {
    const tx = t().hud.codex;
    const heroes = HEROES.filter((k) => this.showSealed || this.met.has(`u:${k}`));
    const head = `<tr><th></th>${TOWERS.map((tw) => `<th title="${t().buildings[tw].name}"><a data-entry="b:${tw}">${BUILDING_ICON[tw]}</a></th>`).join('')}</tr>`;
    const rows = heroes
      .map((h) => {
        const cells = TOWERS.map((tw) => {
          const v = verdict(tw, h).verdict;
          const key = `${tw}|${h}`;
          return `<td class="v-${v}${key === this.atlasPick ? ' on' : ''}" data-cell="${key}">${VERDICT_MARK[v]}</td>`;
        }).join('');
        return `<tr><th><a data-entry="u:${h}">${UNIT_ICON[h]} ${t().units[h].name}</a></th>${cells}</tr>`;
      })
      .join('');
    const legend = (['strong', 'weak', 'cantHit', 'even'] as Verdict[]).map((v) => `<span class="v-${v}">${VERDICT_MARK[v]} ${tx.atlasLegend[v]}</span>`).join('');
    const [tw, h] = this.atlasPick.split('|') as [BuildingKind, UnitKind];
    const why = this.atlasPick ? verdict(tw, h) : null;
    const reason = why ? `<p class="why">${tx.atlasWhy(t().buildings[tw].name, t().units[h].name, tx.atlasLegend[why.verdict], why.traits.join(', '))}</p>${why.verdict === 'cantHit' ? '' : this.steps(tw, h)}` : '';
    return `${para(tx.atlasText, 'dim')}<div class="legend">${legend}</div>${reason}<div class="atlas"><table>${head}${rows}</table></div>${heroes.length < HEROES.length ? para(`${icon('lock')} ${tx.sealedText}`, 'dim') : ''}`;
  }

  /** The square's damage worked out step by step, under its reason. */
  private steps(tower: BuildingKind, hero: UnitKind): string {
    const tx = t().hud.codex.explain;
    if (!(BUILDINGS[tower].attack!.damage > 0)) return para(tx.noDamage, 'dim');
    const rows = shotSteps(tower, hero).map((r) => `<tr><th>${r.label}</th><td>${r.manned}</td><td>${r.empty}</td></tr>`).join('');
    return `<table class="steps"><tr><th></th><th>${tx.manned}</th><th>${tx.empty}</th></tr>${rows}</table>${para(tx.note, 'dim')}`;
  }

  /** The tips already read, in the order the game gives them. */
  private journal(): string {
    const tx = t().hud.codex;
    const seen = this.ctx.tipsSeen();
    const tips = TIPS.filter((tip) => seen.has(tip.id)).map((tip) => {
      if (tip.building) return `<p>${chip(`b:${tip.building}`, `${BUILDING_ICON[tip.building]} ${t().buildings[tip.building].name}`)} ${t().hud.advice.newDefence}</p>`;
      const nudge = t().nudges[tip.id as NudgeId];
      return `<p><b>${nudge.title}</b><br>${nudge.text}</p>`;
    });
    return para(tx.journalText, 'dim') + (tips.length ? tips.join('') : para(tx.journalEmpty, 'dim'));
  }
}
