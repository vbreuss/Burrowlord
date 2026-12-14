import { icon, type IconName } from './icons';
import { keyLabel } from './keys';

/** Geometry of the minimap hub in SVG units, which the hub draws 1:1 in CSS pixels; taken from the approved mockup. */
const M = { x: 110, y: 92, w: 186, h: 186 };
const F = { x: 94, y: 76, w: 218, h: 218, r: 22 };
const TOP = { x: 122, y: 34, w: 162, h: 56, r: 18 };
const BOT = { x: 112, y: 270, w: 182, h: 84, r: 26 };
const L = { cx: 94, cy: 294, r: 27 };
const R = { cx: 312, cy: 294, r: 24 };
const TAB_R = 19;
const TABS = ['ask', 'controls'] as const;
const TAB_ICON: Record<(typeof TABS)[number], IconName> = { ask: 'help', controls: 'keys' };
const GEM_R = 19;
const RUNES = ['ᚱ', 'ᚢ', 'ᚾ', 'ᛖ', 'ᛞ', 'ᛟ'];

const HUB_SIZE = { w: 340, h: 372 };

/** One button of the hub: its `data-tip`, its icon markup, the code of the hotkey printed beside it and the data attribute it is found by. */
export interface HubSlot {
  tip: string;
  icon: string;
  key: string;
  attr: string;
}

/** The `data-tip` of each knob: the side panel's, the menu's and the side panel's two tabs. */
export type HubKnobTips = Record<'side' | 'menu' | (typeof TABS)[number], string>;

/** Spreads n buttons evenly between two x positions, or centres a single one. */
const spread = (n: number, i: number, x0: number, x1: number) => (n === 1 ? (x0 + x1) / 2 : x0 + (i * (x1 - x0)) / (n - 1));

/** Four gems only fit between the knobs a little smaller and spread wider. */
const gemRadius = (n: number) => (n > 3 ? 16 : GEM_R);

export function gemCentre(i: number, n: number): { x: number; y: number } {
  const inset = n > 3 ? 31 : 40;
  return { x: spread(n, i, BOT.x + inset, BOT.x + BOT.w - inset), y: BOT.y + 44 };
}

/** The dark wedge over a spell gem, one of n, for the share of its cooldown still left. */
export function sweepPath(x: number, y: number, left: number, n = 1): string {
  if (left <= 0) return '';
  const r = gemRadius(n);
  const f = Math.min(left, 0.9999);
  const a = f * Math.PI * 2;
  return `M${x} ${y}L${x} ${y - r}A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${(x + r * Math.sin(a)).toFixed(2)} ${(y - r * Math.cos(a)).toFixed(2)}Z`;
}

/** The spell slots' gems, `data-spell` holding the slot; an empty slot (no icon) is drawn as a bare socket. */
export function gemsMarkup(spells: HubSlot[], levels: number): string {
  const r = gemRadius(spells.length);
  return spells
    .map((s, i) => {
      const { x, y } = gemCentre(i, spells.length);
      const key = `<text class="hk" x="${x + r * 0.8}" y="${y - r * 0.7}" data-code="${s.key}">${keyLabel(s.key)}</text>`;
      if (!s.icon) return `<g class="well gem empty" ${s.attr} data-tip="${s.tip}">${well(x, y, r)}<circle class="socket" cx="${x}" cy="${y}" r="${r - 6}"/>${key}</g>`;
      const pips = Array.from({ length: levels }, (_, p) => `<circle class="pip" cx="${x + (p - (levels - 1) / 2) * 7}" cy="${y + r + 8}" r="2"/>`).join('');
      return `<g class="well gem" ${s.attr} data-tip="${s.tip}">${well(x, y, r, true)}${place(s.icon, x, y, r + 2)}<path class="cd"/><path class="hold"/><text class="cdt" x="${x}" y="${y + 4}"></text>${pips}${key}</g>`;
    })
    .join('');
}

/** Puts an icon of the game's family at a point; the HUD's own `.i` sizing would otherwise override the size. */
function place(svg: string, x: number, y: number, s: number): string {
  return svg.replace('<svg class="i"', `<svg class="ic" x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}"`);
}

/** An iron socket: a soot edge, an iron ring with four rivets, and the dark well (or gem) inside. */
function well(x: number, y: number, r: number, gem = false): string {
  const rivets = [1, 3, 5, 7].map((k) => `<circle class="rivet" cx="${(x + Math.cos((k * Math.PI) / 4) * (r + 1.6)).toFixed(1)}" cy="${(y + Math.sin((k * Math.PI) / 4) * (r + 1.6)).toFixed(1)}" r="0.9"/>`).join('');
  return `<circle class="edge" cx="${x}" cy="${y}" r="${r + 3.5}"/><circle class="ring" cx="${x}" cy="${y}" r="${r + 1.6}"/>${rivets}<circle cx="${x}" cy="${y}" r="${r}" fill="url(#hub-${gem ? 'gem' : 'well'})"/><ellipse cx="${x}" cy="${y - r * 0.45}" rx="${r * 0.6}" ry="${r * 0.25}" fill="#fff" opacity="${gem ? 0.12 : 0.05}"/>`;
}

function shapes(attrs: string): string {
  return `<rect x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}" rx="${F.r}" ${attrs}/>
    <path d="M${TOP.x} ${TOP.y + TOP.h}V${TOP.y + TOP.r}q0 -${TOP.r} ${TOP.r} -${TOP.r}H${TOP.x + TOP.w - TOP.r}q${TOP.r} 0 ${TOP.r} ${TOP.r}V${TOP.y + TOP.h}Z" ${attrs}/>
    <path d="M${BOT.x} ${BOT.y}V${BOT.y + BOT.h - BOT.r}q0 ${BOT.r} ${BOT.r} ${BOT.r}H${BOT.x + BOT.w - BOT.r}q${BOT.r} 0 ${BOT.r} -${BOT.r}V${BOT.y}Z" ${attrs}/>
    <circle cx="${L.cx}" cy="${L.cy}" r="${L.r}" ${attrs}/>
    <circle cx="${R.cx}" cy="${R.cy}" r="${R.r}" ${attrs}/>`;
}

/** The stone frame under the minimap: rim, face, runes and the shared gradients and filters. */
function base(): string {
  const stop = (offset: number, v: string, opacity = 1) => `<stop offset="${offset}" style="stop-color:var(${v});stop-opacity:${opacity}"/>`;
  const runes = RUNES.map((r, i) => `<text class="rune" x="${F.x + F.w - 8}" y="${F.y + 40 + i * 24}">${r}</text>`).join('');
  return `<svg class="hub-base" viewBox="0 0 ${HUB_SIZE.w} ${HUB_SIZE.h}" aria-hidden="true">
    <defs>
      <linearGradient id="hub-face" x1="0" y1="0" x2="0" y2="1">${stop(0, '--bone-face1')}${stop(1, '--bone-face2')}</linearGradient>
      <linearGradient id="hub-rim" x1="0" y1="0" x2="1" y2="1">${stop(0, '--bone-rim-hi')}${stop(0.35, '--bone-rim')}${stop(0.7, '--bone-edge')}${stop(1, '--bone-rim')}</linearGradient>
      <radialGradient id="hub-well" cx=".5" cy=".38" r=".65">${stop(0, '--bone-well1')}${stop(1, '--bone-well2')}</radialGradient>
      <radialGradient id="hub-gem" cx=".45" cy=".35" r=".7">${stop(0, '--mana-glow', 0.55)}${stop(0.5, '--bone-well1')}${stop(1, '--bone-well2')}</radialGradient>
      <filter id="hub-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <filter id="hub-mglow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <filter id="hub-shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000" flood-opacity=".85"/></filter>
      <linearGradient id="hub-iron" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a9aa6"/><stop offset=".35" stop-color="#4a4a54"/><stop offset="1" stop-color="#1e1e24"/></linearGradient>
      <pattern id="hub-chisel" width="14" height="10" patternUnits="userSpaceOnUse"><path d="M0 9.5h14M7 0v5M0 4.5h14" stroke="#000" stroke-opacity=".22" stroke-width=".8"/><path d="M2 2h3M9 7h3" stroke="#fff" stroke-opacity=".06"/></pattern>
    </defs>
    <g filter="url(#hub-shadow)">${shapes('fill="url(#hub-rim)" stroke="url(#hub-rim)" stroke-width="7" stroke-linejoin="round"')}</g>
    <g class="edge-fill">${shapes('stroke-width="3"')}</g>
    ${shapes('fill="url(#hub-face)"')}
    ${shapes('fill="url(#hub-chisel)"')}
    <rect class="inner-rim" x="${F.x + 4}" y="${F.y + 4}" width="${F.w - 8}" height="${F.h - 8}" rx="${F.r - 4}"/>
    ${runes}
  </svg>`;
}

/** A round stone boss like the frame's knob mounts, for knobs that come and go and so cannot live in the static base. */
function boss(x: number, y: number, r: number): string {
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#hub-rim)" stroke="url(#hub-rim)" stroke-width="7"/><circle cx="${x}" cy="${y}" r="${r}" style="fill:var(--bone-edge);stroke:var(--bone-edge)" stroke-width="3"/><circle cx="${x}" cy="${y}" r="${r}" fill="url(#hub-face)"/>`;
}

/** The buttons, gems, mana groove and knobs, drawn above the minimap since the knobs reach over its edge. */
function top(crest: HubSlot[], knob: HubKnobTips): string {
  const tabY = (i: number) => L.cy - L.r - 3.5 - (TAB_R + 10) * (2 * i + 1);
  const stalkTop = tabY(TABS.length - 1);
  const bar = (w: number, attrs: string) => `<rect x="${L.cx - w / 2}" y="${stalkTop}" width="${w}" height="${L.cy - stalkTop}" rx="${w / 2}" ${attrs}/>`;
  const stalk = bar(10, 'fill="url(#hub-rim)" stroke="url(#hub-rim)" stroke-width="5"') + bar(6, 'style="fill:var(--bone-edge)"') + bar(2, 'class="vein"');
  const tabs = TABS.map((tab, i) => {
    const y = tabY(i);
    return `<g class="well" data-tab="${tab}" data-tip="${knob[tab]}">${boss(L.cx, y, TAB_R)}${well(L.cx, y, TAB_R - 7)}${place(icon(TAB_ICON[tab]), L.cx, y, 14)}</g>`;
  }).join('');
  const crestMarkup = crest
    .map((s, i) => {
      const x = spread(crest.length, i, TOP.x + 25, TOP.x + TOP.w - 25);
      const y = TOP.y + 27;
      return `<g class="well" ${s.attr} data-tip="${s.tip}">${well(x, y, 15)}${place(s.icon, x, y, 17)}<text class="hk" x="${x + 11}" y="${y + 17}" data-code="${s.key}">${keyLabel(s.key)}</text></g>`;
    })
    .join('');
  const arc = `M${BOT.x + 22} ${M.y + M.h + 7}Q${BOT.x + BOT.w / 2} ${M.y + M.h + 17} ${BOT.x + BOT.w - 22} ${M.y + M.h + 7}`;
  return `<svg class="hub-top" viewBox="0 0 ${HUB_SIZE.w} ${HUB_SIZE.h}">
    <rect class="map-edge" x="${M.x}" y="${M.y}" width="${M.w}" height="${M.h}" rx="10"/>
    <g class="mana" data-tip="spell:mana"><path class="groove" d="${arc}"/><path class="fill" data-el="manaFill" d="${arc}" pathLength="100" stroke-dasharray="0 100"/><path class="hit" d="${arc}"/></g>
    ${crestMarkup}
    <g data-el="gems"></g>
    <g class="side-tabs" data-el="sideTabs">${stalk}${tabs}</g>
    <g class="well knob" data-el="sideKnob" data-knob="side" data-tip="${knob.side}">${well(L.cx, L.cy, 17)}${place(icon('journal'), L.cx, L.cy, 19)}
      <circle class="pulse" cx="${L.cx}" cy="${L.cy}" r="21"><animate attributeName="r" values="19;24;19" dur="1.8s" repeatCount="indefinite"/><animate attributeName="opacity" values=".8;.1;.8" dur="1.8s" repeatCount="indefinite"/></circle></g>
    <g class="well" data-el="menuKnob" data-knob="menu" data-tip="${knob.menu}">${well(R.cx, R.cy, 14)}${place(icon('menu'), R.cx, R.cy, 15)}</g>
  </svg>`;
}

/** The whole hub frame; the minimap canvas goes into the `#mapwell` hole between the two layers, the spell gems into `gems` (see `gemsMarkup`). */
export function hubMarkup(crest: HubSlot[], knob: HubKnobTips): string {
  return `${base()}<div id="mapwell" data-el="mapframe" style="left:${M.x}px;top:${M.y}px;width:${M.w}px;height:${M.h}px"></div>${top(crest, knob)}`;
}
