import { CONFIG } from '../sim/config';
import type { Game } from '../sim/game';
import type { Building } from '../sim/types';

export interface BannerState {
  rank: number;
  /** Share of the way to the next rank, 0 while the era cap holds it back or at the top rank. */
  fill: number;
  /** The highest rank the Core's era allows. */
  cap: number;
}

export function bannerState(game: Game, b: Building): BannerState {
  const rank = game.towerRank(b);
  const cap = game.towerRankCap();
  const next = CONFIG.towerRankXp[rank];
  const from = rank ? CONFIG.towerRankXp[rank - 1] : 0;
  const fill = next === undefined || rank >= cap ? 0 : Math.min(1, ((b.xp ?? 0) - from) / (next - from));
  return { rank, fill, cap };
}

const CHEVRON = 'M1 9.5 12 1.5 23 9.5 23 13.5 12 5.8 1 13.5Z';
const GOLD = '#f0b45a';

/**
 * A war banner with one chevron per rank, the next one filling from the bottom and ranks the era cap holds back dashed.
 * `pole` adds the staff it stands on in the world; `id` keeps the clip paths apart when several banners share a page.
 */
export function bannerSvg({ rank, fill, cap }: BannerState, width: number, pole: boolean, id = 'rb'): string {
  const [x0, y0, w, h] = pole ? [-5, -6, 27, 98] : [-1, -1, 22, 62];
  let marks = '';
  for (let k = 1; k <= CONFIG.towerRankXp.length; k++) {
    const share = k <= rank ? 1 : k === rank + 1 ? fill : 0;
    const locked = k > cap;
    const clip = `${id}${k}`;
    marks += `<g transform="translate(3 ${40 - (k - 1) * 7.5}) scale(0.583)"><clipPath id="${clip}"><path d="${CHEVRON}"/></clipPath>
      <path d="${CHEVRON}" fill="${locked ? 'none' : '#1a0a0c'}" stroke="${locked ? '#9a8a70' : '#7a5a4a'}" stroke-width="1.4"${locked ? ' stroke-dasharray="2.2 1.8"' : ''}/>
      ${share > 0 ? `<rect y="${15 - 15 * share}" width="24" height="${15 * share}" fill="${share >= 1 ? GOLD : '#f0b45acc'}" clip-path="url(#${clip})"/>` : ''}</g>`;
  }
  const staff = pole ? `<rect x="-3.2" y="-5" width="2.2" height="97" fill="#8a7a5a"/><circle cx="-2.1" cy="-5" r="2" fill="${GOLD}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${(width * h) / w}" viewBox="${x0} ${y0} ${w} ${h}">${staff}
    <path d="M0 0H20V60L10 52L0 60Z" fill="#3a1218" stroke="#7a3a3a"/><path d="M0 0H20V2.5H0Z" fill="${GOLD}" opacity=".8"/>${marks}</svg>`;
}
