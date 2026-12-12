import { BUILDINGS, CONFIG, UNIT_STATS } from './config';
import type { Game } from './game';
import type { UnitKind } from './types';

const WEIGHTS: [UnitKind, number][] = [
  ['squire', 4],
  ['archer', 3],
  ['priest', 1],
  ['dwarf', 1],
  ['paladin', 2],
];

/** Runs the hero base: abstract income, training, watchtowers and raids that grow over time. */
export class HeroCommander {
  gold = 0;
  raids = 0;
  nextRaid = CONFIG.heroFirstRaid;
  nextTower = CONFIG.heroTowerInterval;
  private nextKind: UnitKind | null = null;

  update(g: Game, dt: number): void {
    this.gold += (CONFIG.heroIncome + CONFIG.heroIncomeGrowth * g.time) * dt;
    this.train(g);
    this.buildTowers(g);
    this.raid(g);
  }

  popCap(g: Game): number {
    return Math.floor(CONFIG.heroBasePop + CONFIG.heroPopGrowth * g.time);
  }

  raidSize(): number {
    return 3 + 2 * this.raids;
  }

  private train(g: Game): void {
    const queued = g.buildings.filter((b) => b.faction === 'hero').reduce((s, b) => s + b.queue.length, 0);
    if (g.heroes().length + queued >= this.popCap(g)) return;
    this.nextKind ??= this.pickKind(g);
    const kind = this.nextKind;
    const cost = CONFIG.heroUnitCost[kind] ?? 0;
    const building = g.buildings.find((b) => b.faction === 'hero' && b.built && !b.dead && BUILDINGS[b.kind].trains?.includes(kind) && b.queue.length < 2);
    if (!building || this.gold < cost) return;
    this.gold -= cost;
    g.enqueueFree(building, kind);
    this.nextKind = null;
  }

  private pickKind(g: Game): UnitKind {
    const unlocked = WEIGHTS.filter(([kind]) => (CONFIG.heroUnlock[kind] ?? 0) <= g.time && UNIT_STATS[kind].faction === 'hero');
    const total = unlocked.reduce((s, [, w]) => s + w, 0);
    let roll = g.rng() * total;
    for (const [kind, w] of unlocked) {
      roll -= w;
      if (roll < 0) return kind;
    }
    return 'squire';
  }

  private buildTowers(g: Game): void {
    if (g.time < this.nextTower) return;
    this.nextTower += CONFIG.heroTowerInterval;
    const slot = g.towerSlots.find((s) =>
      g.footprint({ x: s.x, y: s.y, size: BUILDINGS.tower.size }).every((i) => g.grid.isOpen(i) && g.grid.occupant[i] < 0),
    );
    if (!slot || this.gold < CONFIG.heroTowerCost) return;
    this.gold -= CONFIG.heroTowerCost;
    g.addBuilding('tower', slot.x, slot.y, false);
  }

  private raid(g: Game): void {
    if (g.time < this.nextRaid) return;
    const defenders = g.heroes().filter((h) => h.stance === 'guard');
    const size = this.raidSize();
    if (defenders.length < size) {
      this.nextRaid += 30;
      return;
    }
    for (const h of defenders.slice(0, size)) {
      h.stance = 'aggressive';
      h.anchor = -1;
      h.activity = 'raid';
      h.path = [];
    }
    this.raids++;
    this.nextRaid += CONFIG.heroRaidInterval;
    g.log(`The heroes are marching on your dungeon! (raid ${this.raids})`);
  }
}
