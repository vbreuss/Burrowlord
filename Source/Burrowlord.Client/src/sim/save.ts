import { Game } from './game';
import { Grid } from './grid';
import { MIGRATIONS } from './migrations';
import { createRng, type Rng } from './rng';
import { WaveDirector } from './waves';

/** The version of the saves this build writes; older ones are migrated when they are loaded. */
export const SAVE_VERSION = MIGRATIONS.length + 1;

/**
 * A whole game as plain JSON. The object graph is walked as it is, so fields added to the game later are saved without
 * touching this file; only a new class or a new kind of container needs an entry here.
 */
export type SaveData = { root: Encoded };

type Encoded = null | boolean | number | string | Encoded[] | { [key: string]: Encoded };

const CLASSES: Record<string, object> = { Game: Game.prototype, Grid: Grid.prototype, WaveDirector: WaveDirector.prototype };
const CLASS_OF = new Map<object, string>(Object.entries(CLASSES).map(([name, proto]) => [proto, name]));
const TYPED: Record<string, new (values: number[]) => ArrayLike<number>> = { Uint8Array, Int32Array, Float32Array, Float64Array, Uint16Array, Int16Array, Uint32Array };

export function serializeGame(game: Game): SaveData {
  const ids = new Map<object, number>();
  const encode = (v: unknown): Encoded => {
    if (v === undefined) return { $u: 1 };
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : { $n: String(v) };
    if (typeof v !== 'object' && typeof v !== 'function') throw new Error(`Cannot save a ${typeof v}`);
    const seen = ids.get(v);
    if (seen !== undefined) return { $r: seen };
    const $i = ids.size;
    ids.set(v, $i);
    if (typeof v === 'function') {
      if (typeof (v as Rng).state !== 'number') throw new Error('Cannot save a function');
      return { $i, $rng: (v as Rng).state };
    }
    if (Array.isArray(v)) return { $i, $a: v.map(encode) };
    if (v instanceof Set) return { $i, $s: [...v].map(encode) };
    if (v instanceof Map) return { $i, $m: [...v].map(([k, x]) => [encode(k), encode(x)]) };
    if (ArrayBuffer.isView(v)) {
      const name = v.constructor.name;
      if (!TYPED[name]) throw new Error(`Cannot save a ${name}`);
      return { $i, $t: name, $d: Array.from(v as unknown as ArrayLike<number>) };
    }
    const proto = Object.getPrototypeOf(v);
    const cls = proto === Object.prototype || proto === null ? '' : CLASS_OF.get(proto);
    if (cls === undefined) throw new Error(`Cannot save an instance of ${proto.constructor?.name}`);
    const $o: Record<string, Encoded> = {};
    for (const [k, x] of Object.entries(v)) $o[k] = v === game && k === 'effects' ? { $a: [], $i: -1 } : encode(x);
    return { $i, $c: cls, $o };
  };
  return { root: encode(game) };
}

/** The saved game, brought up to this build's save version from the one it was saved at. */
export function restoreGame(data: SaveData, version = SAVE_VERSION): Game {
  const objects = new Map<number, unknown>();
  const decode = (e: Encoded): unknown => {
    if (e === null || typeof e !== 'object') return e;
    if (Array.isArray(e)) throw new Error('Corrupt save');
    if ('$u' in e) return undefined;
    if ('$n' in e) return Number(e.$n);
    if ('$r' in e) {
      if (!objects.has(e.$r as number)) throw new Error('Corrupt save');
      return objects.get(e.$r as number);
    }
    const id = e.$i as number;
    const keep = <T>(v: T): T => (objects.set(id, v), v);
    if ('$rng' in e) {
      const rng = keep(createRng(0));
      rng.state = e.$rng as number;
      return rng;
    }
    if ('$a' in e) {
      const out = keep([] as unknown[]);
      for (const x of e.$a as Encoded[]) out.push(decode(x));
      return out;
    }
    if ('$s' in e) {
      const out = keep(new Set<unknown>());
      for (const x of e.$s as Encoded[]) out.add(decode(x));
      return out;
    }
    if ('$m' in e) {
      const out = keep(new Map<unknown, unknown>());
      for (const [k, x] of e.$m as Encoded[][]) out.set(decode(k), decode(x));
      return out;
    }
    if ('$t' in e) {
      const Ctor = TYPED[e.$t as string];
      if (!Ctor) throw new Error('Corrupt save');
      return keep(new Ctor(e.$d as number[]));
    }
    if ('$o' in e) {
      const cls = e.$c as string;
      if (cls && !CLASSES[cls]) throw new Error('Corrupt save');
      const out = keep(Object.create(cls ? CLASSES[cls] : Object.prototype) as Record<string, unknown>);
      for (const [k, x] of Object.entries(e.$o as Record<string, Encoded>)) out[k] = decode(x);
      return out;
    }
    throw new Error('Corrupt save');
  };
  const game = decode(data.root);
  if (!(game instanceof Game)) throw new Error('Corrupt save');
  for (const migrate of MIGRATIONS.slice(version - 1)) migrate(game);
  return game;
}
