import { t, upgradeName } from '../i18n';
import { BUILDINGS, ERA_TECHS, TECHS } from '../sim/config';
import type { Game } from '../sim/game';
import type { TechId } from '../sim/types';
import { icon } from './icons';
import { formatCost, TECH_ICON } from './text';

export type ResearchGroup = 'economy' | 'creatures' | 'towers' | 'earthworks';
export type ResearchLane = 'diglings' | 'farms' | 'claws' | 'hide' | 'crews' | 'physical' | 'arcane' | 'poison' | 'fire' | 'lightning' | 'acid' | 'reaping' | 'earthworks';

/** The Archive's research as the tree shows it: rows grouped by what they improve, each row one or more chains in the order they must be researched. */
export const RESEARCH_TREE: [ResearchGroup, [ResearchLane, TechId[][]][]][] = [
  ['economy', [
    ['diglings', [['tireless'], ['bigPacks', 'ladenPacks']]],
    ['farms', [['fungalBloom'], ['sporecraft'], ['runecraft']]],
  ]],
  ['creatures', [
    ['claws', [['claws1', 'claws2']]],
    ['hide', [['hide1', 'hide2']]],
    ['crews', [['battleLore'], ['drilledCrews', 'veterans', 'bondedCrews']]],
  ]],
  ['towers', [
    ['physical', [['serratedBolts', 'heavyShells', 'skyBarbs', 'boneMastery']]],
    ['arcane', [['focus', 'unweaving', 'lingeringHex', 'arcaneMastery']]],
    ['poison', [['venomBolts', 'virulence', 'contagion']]],
    ['fire', [['pitch', 'wildfire', 'inferno']]],
    ['lightning', [['stormRods', 'conductors', 'overcharge']]],
    ['acid', [['corrodedSpikes', 'deepRot']]],
    ['reaping', [['soulHarvest', 'graveCall']]],
  ]],
  ['earthworks', [
    ['earthworks', [['deeperTar', 'resonance', 'quicksand', 'bedrock', 'earthMastery']]],
  ]],
];

/** The Archive level whose column a research sits in. */
export function researchLevel(tech: TechId): number {
  return TECHS[tech].era - 1;
}

const LEVELS = [1, 2, 3];

/** Why the research cannot be started now, leaving out cost and a full queue; null if it can. */
export function researchLock(game: Game, tech: TechId): string | null {
  const def = TECHS[tech];
  const tx = t().hud;
  if (def.era > game.era()) return tx.requiresEra(t().eras[def.era]);
  if (!ERA_TECHS.includes(tech)) {
    const archive = game.archive();
    if (!archive) return tx.researchTree.needsArchive;
    if (archive.ruined) return tx.researchTree.ruined;
    if (researchLevel(tech) > game.archiveLevel()) return tx.requiresUpgrade(levelName(researchLevel(tech)));
  }
  if (def.requires && !game.techs.has(def.requires)) return tx.requiresTech(t().techs[def.requires].name);
  if (def.line && !game.hasTowerLine(def.line)) return tx.requiresLine[def.line];
  return null;
}

/** What the Archive is called at a level: its own name, then the name of each upgrade. */
function levelName(level: number): string {
  return level <= 1 ? t().buildings.archive.name : upgradeName('archive', BUILDINGS.archive.upgrades![level - 2]);
}

type NodeState = 'done' | 'running' | 'queued' | 'ready' | 'poor' | 'locked';

const ROWS: TechId[][] = RESEARCH_TREE.flatMap(([, lanes]) => lanes.map(([, chains]) => LEVELS.flatMap((l) => chains.flat().filter((id) => researchLevel(id) === l))));
const PREVIOUS = new Map<TechId, TechId>(RESEARCH_TREE.flatMap(([, lanes]) => lanes.flatMap(([, chains]) => chains.flatMap((c) => c.slice(1).map((id, k): [TechId, TechId] => [id, c[k]])))));

/** The Archive's research tree: every research by row and Archive level, with what each one needs. Opened from the Archive's card. */
export class ResearchTree {
  readonly el = document.createElement('div');
  private selected: TechId = ROWS[0][0];
  private built = '';

  constructor(private readonly ctx: { game: () => Game; close: () => void }) {
    this.el.id = 'research';
    this.el.addEventListener('click', (e) => this.onClick(e));
    window.addEventListener('resize', () => this.drawLinks());
  }

  /** Called every frame while the tree is open. */
  update(): void {
    const game = this.ctx.game();
    const key = `${game.archiveLevel()}/${game.era()}`;
    if (key !== this.built) {
      this.built = key;
      this.render(game);
    }
    for (const node of this.el.querySelectorAll<HTMLElement>('[data-tech]')) {
      const id = node.dataset.tech as TechId;
      const state = this.state(game, id);
      const cls = `round small node ${state}${id === this.selected ? ' sel' : ''}${id.endsWith('Mastery') ? ' mastery' : ''}`;
      if (node.className !== cls) node.className = cls;
    }
    for (const path of this.el.querySelectorAll<SVGPathElement>('path[data-from]')) path.classList.toggle('lit', game.techs.has(path.dataset.from as TechId));
    this.setHtml('.slots', this.slots(game));
    this.setHtml('.detail', this.detail(game));
  }

  /** Arrow keys walk the tree, Enter researches the picked one; true if the key was used. */
  key(code: string): boolean {
    const row = ROWS.findIndex((r) => r.includes(this.selected));
    const col = ROWS[row].indexOf(this.selected);
    if (code === 'ArrowLeft' || code === 'ArrowRight') {
      this.selected = ROWS[row][Math.max(0, Math.min(ROWS[row].length - 1, col + (code === 'ArrowLeft' ? -1 : 1)))];
    } else if (code === 'ArrowUp' || code === 'ArrowDown') {
      const next = ROWS[Math.max(0, Math.min(ROWS.length - 1, row + (code === 'ArrowUp' ? -1 : 1)))];
      const level = researchLevel(this.selected);
      this.selected = next.reduce((best, id) => (Math.abs(researchLevel(id) - level) < Math.abs(researchLevel(best) - level) ? id : best));
    } else if (code === 'Enter' || code === 'NumpadEnter') this.act();
    else return false;
    return true;
  }

  private state(game: Game, id: TechId): NodeState {
    if (game.techs.has(id)) return 'done';
    const queue = game.archive()?.queue ?? [];
    const at = queue.findIndex((q) => q.type === 'tech' && q.tech === id);
    if (at >= 0) return at < game.archiveLevel() ? 'running' : 'queued';
    if (researchLock(game, id)) return 'locked';
    return game.canAfford(TECHS[id].cost) ? 'ready' : 'poor';
  }

  private render(game: Game): void {
    const tx = t().hud.researchTree;
    const level = game.archiveLevel();
    const head = LEVELS.map((l) => {
      const lock = l > level ? (BUILDINGS.archive.upgrades![l - 2].era > game.era() ? t().hud.requiresEra(t().eras[BUILDINGS.archive.upgrades![l - 2].era]) : t().hud.requiresUpgrade(levelName(l))) : '';
      return `<div class="lv${l > level ? ' shut' : ''}"><b>${levelName(l)}</b><small>${lock ? `${icon('lock')} ${lock}` : '&nbsp;'}</small></div>`;
    }).join('');
    const node = (id: TechId) => `<button class="round small node" data-tech="${id}" data-tip="t:${id}">${TECH_ICON[id]}</button>`;
    const rows = RESEARCH_TREE.map(([group, lanes]) =>
      `<div class="grp">${tx.groups[group]}</div>` +
      lanes.map(([lane, chains]) => `<div class="lane">${tx.lanes[lane]}</div>${LEVELS.map((l) => `<div class="cell${l > level ? ' shut' : ''}">${chains.flat().filter((id) => researchLevel(id) === l).map(node).join('')}</div>`).join('')}`).join(''),
    ).join('');
    this.el.innerHTML = `<div class="panel plaque">
      <header><h2>${icon('archive')} ${tx.title}</h2><span class="slots"></span><button class="btn" data-research="close">${t().hud.close} <kbd>Esc</kbd></button></header>
      <div class="body"><div class="treewrap"><svg class="links"></svg><div class="tree"><div></div>${head}${rows}</div></div><div class="detail"></div></div>
      <p class="hint">${tx.hint}</p>
    </div>`;
    this.drawLinks();
  }

  /** Arrows from each research to the ones that need it; measured from the laid-out tree, so drawn again whenever it moves. */
  private drawLinks(): void {
    const svg = this.el.querySelector('svg.links');
    if (!svg || !this.el.offsetParent) return;
    const box = svg.getBoundingClientRect();
    const at = (id: TechId) => this.el.querySelector(`[data-tech="${id}"]`)!.getBoundingClientRect();
    const scale = box.width / (svg.clientWidth || box.width);
    svg.innerHTML = [...PREVIOUS]
      .map(([id, from]) => {
        const a = at(from);
        const b = at(id);
        const x1 = (a.right - box.left) / scale;
        const y1 = (a.top + a.height / 2 - box.top) / scale;
        const x2 = (b.left - box.left) / scale;
        const y2 = (b.top + b.height / 2 - box.top) / scale;
        const mid = (x1 + x2) / 2;
        return `<path data-from="${from}" d="M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}"/>`;
      })
      .join('');
  }

  private slots(game: Game): string {
    const archive = game.archive();
    const total = game.archiveLevel();
    if (!archive || !total) return '';
    const running = archive.queue.slice(0, total);
    const wells = Array.from({ length: BUILDINGS.archive.upgrades!.length + 1 }, (_, k) => {
      const q = running[k];
      return k >= total ? `<i class="shut">${icon('lock')}</i>` : q?.type === 'tech' ? `<i class="on" data-tip="t:${q.tech}">${TECH_ICON[q.tech]}</i>` : '<i></i>';
    });
    return `${t().hud.researchTree.slots(running.length, total)} ${wells.join('')}`;
  }

  private detail(game: Game): string {
    const id = this.selected;
    const tx = t().hud.researchTree;
    const def = TECHS[id];
    const state = this.state(game, id);
    const needs: [string, boolean][] = [[levelName(researchLevel(id)), researchLevel(id) <= game.archiveLevel()]];
    const before = PREVIOUS.get(id);
    if (before) needs.push([t().techs[before].name, game.techs.has(before)]);
    if (def.line) needs.push([t().hud.requiresLine[def.line], game.hasTowerLine(def.line)]);
    // The list already shows what is missing; only a lock it cannot show (an era, no Archive, a ruin) gets its own line.
    const lock = state === 'locked' && needs.every(([, ok]) => ok) ? researchLock(game, id) : null;
    const action =
      state === 'done' ? `<span class="chip">${tx.done}</span>`
      : state === 'running' || state === 'queued' ? `<button class="btn" data-research="cancel">${tx.cancel}</button> <span class="chip">${state === 'running' ? tx.running : tx.queued}</span>`
      : `<button class="btn primary" data-research="start"${state === 'ready' ? '' : ' disabled'}>${tx.start} <kbd>Enter</kbd></button>`;
    return `<h3>${TECH_ICON[id]} ${t().techs[id].name}</h3>
      <p>${t().techs[id].text}</p>
      <div class="cost">${formatCost(def.cost, game.resources)} · ${icon('time')} ${def.time}s</div>
      <ul>${needs.map(([text, ok]) => `<li class="${ok ? 'ok' : 'no'}">${ok ? '✓' : '✗'} ${text}</li>`).join('')}</ul>
      ${lock ? `<p class="warn">${lock}</p>` : ''}
      <div class="act">${action}</div>`;
  }

  private act(): void {
    const game = this.ctx.game();
    const archive = game.archive();
    if (!archive) return;
    const at = archive.queue.findIndex((q) => q.type === 'tech' && q.tech === this.selected);
    if (at >= 0) game.cancelQueued(archive.id, at);
    else game.queueTech(archive.id, this.selected);
  }

  private onClick(e: MouseEvent): void {
    const target = e.target as Element;
    if (target === this.el || target.closest('[data-research="close"]')) return this.ctx.close();
    if (target.closest('[data-research="start"], [data-research="cancel"]')) return this.act();
    const node = target.closest<HTMLElement>('[data-tech]');
    if (!node) return;
    // A second click on the picked research starts it, so the tree can be worked with the mouse alone.
    if (node.dataset.tech === this.selected) this.act();
    else this.selected = node.dataset.tech as TechId;
  }

  private setHtml(selector: string, html: string): void {
    const el = this.el.querySelector<HTMLElement>(selector);
    if (el && el.dataset.html !== html) {
      el.dataset.html = html;
      el.innerHTML = html;
    }
  }

  /** Draws the arrows once the tree is on screen, since they are measured from it. */
  shown(): void {
    this.built = '';
  }
}
