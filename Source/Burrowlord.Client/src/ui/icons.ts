/**
 * The game's one icon family: chiselled glyphs on a 24-unit grid, a 2 stroke with round ends and a 42% fill for
 * weight, all in currentColor so each icon takes the colour of where it sits.
 */

import type { Immunity } from '../sim/types';

const line = (d: string) => `<path d="${d}"/>`;
const fill = (d: string) => `<path d="${d}" fill="currentColor" fill-opacity=".42"/>`;
const solid = (d: string) => `<path d="${d}" fill="currentColor" stroke="none"/>`;
const ring = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const disc = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" fill-opacity=".42"/>`;
const dot = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
/** Double chevron in the top-right corner marking the second rank of a research; the base glyph shrinks out of its way. */
const rank2 = (base: string) => `<g transform="translate(-1.5 1.5) scale(.9)">${base}</g>${line('M17.5 6.5 20 4l2.5 2.5M17.5 10 20 7.5l2.5 2.5')}`;

const CLAWS = line('M4 4c2.5 5 2.5 11.5-.5 16.5M9 4c2.5 5.5 2.5 12-.5 17M14 5c2.5 5 2.5 11.5-.5 16');
const HIDE = fill('M5 4.5c2 1 4 1 6 0 2 1 4 1 6 0l-1 5 2 4-3 2 1 5c-2-1-3-1-5 0-2-1-3-1-5 0l1-5-3-2 2-4z');
const SHIELD = fill('M12 3l7.5 3v6c0 4.5-3.2 7.8-7.5 9-4.3-1.2-7.5-4.5-7.5-9V6z');
const PICK = line('M5 19.5 15 9.5') + fill('M9.5 4Q19.5 3 20.5 14.5Q17 7.5 9.5 4z');
const MUSHROOM = fill('M3.5 12.5a8.5 7.5 0 0 1 17 0z') + line('M9 12.5V19a1.5 1.5 0 0 0 1.5 1.5h3A1.5 1.5 0 0 0 15 19v-6.5') + dot(9, 9, 1.2) + dot(14.5, 8, 1.4);
const CRATE = fill('M4 8l8-4 8 4v8.5l-8 4-8-4z') + line('M4 8l8 4 8-4M12 12v8.5');
const WALL =
  fill('M3 5.5h18v14H3z') + line('M3 10.2h18M3 14.8h18M9 5.5v4.7M15 5.5v4.7M6 10.2v4.6M12 10.2v4.6M18 10.2v4.6M9 14.8v4.7M15 14.8v4.7');
const BOLT = fill('M13.5 2.5 5 13.5h6l-1.5 8 9-11.5h-6z');
const SPIKES = line('M3 20.5h18') + fill('M5 20.5 7.5 11l2.5 9.5M10 20.5 12.5 7l2.5 13.5M15 20.5 17.5 11l2.5 9.5');
const IDLE = line('M4 10h5l-5 6h5M13 4h7l-7 8h7');
const WRENCH = fill('M14.5 6.5a4 4 0 0 0-5.3 5L4 16.7 7.3 20l5.2-5.2a4 4 0 0 0 5-5.3l-2.5 2.5-2.5-.5-.5-2.5z');

const ICONS = {
  // resources
  gold: disc(12, 12, 8) + ring(12, 12, 8) + ring(12, 12, 4.5),
  stone: fill('M4 15.5 6.5 8 12 4.5l6.5 3.5 1.5 8-7 4z') + line('M6.5 8 12 11.5l7.5-.5M12 11.5V20'),
  iron: fill('M3 17l3.5-7h11L21 17z') + line('M6.5 10 8.5 6.5h7l2 3.5'),
  fungus: MUSHROOM,
  souls: fill('M12 3c3.5 3 6 6 6 9.5a6 6 0 0 1-12 0C6 9.5 8 7.5 9.5 5.5c.2 2 1 3 2.5 3.5C11.5 7 11.5 5 12 3z') + dot(10, 13.5, 1.1) + dot(14, 13.5, 1.1),
  crystal: fill('M12 2.5l4 5-1.5 13h-5L8 7.5z') + line('M8 7.5h8M12 2.5v18') + fill('M16.5 20.5l1.5-8 3 3-1 5z'),

  // status
  core: disc(12, 12, 5.5) + ring(12, 12, 5.5) + '<ellipse cx="12" cy="12" rx="10" ry="3.8" transform="rotate(-25 12 12)"/>',
  score: fill('M12 3.5 14.35 9.26 20.56 9.72 15.8 13.74 17.29 19.78 12 16.5 6.71 19.78 8.2 13.74 3.44 9.72 9.65 9.26z'),
  pop: ring(12, 8, 3.5) + fill('M5 20.5a7 7 0 0 1 14 0z'),
  power: BOLT,
  idle: IDLE,
  shard: fill('M12 3l5 9-5 9-5-9z') + line('M7 12h10'),
  relic: fill('M7 4h10l4 5-9 11L3 9z') + line('M3 9h18M9.5 4 12 20l2.5-16'),
  wave: line('M5 5l10.5 10.5M19 5 8.5 15.5M13.5 17.5l4-4M6.5 13.5l4 4M15.5 15.5l4 4M8.5 15.5l-4 4'),
  map: fill('M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z') + line('M9 4v13.5M15 6.5V20'),
  hint: fill('M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z') + line('M9.5 18.5h5M10.5 21h3'),
  hand: fill('M8.5 13V6.5a1.5 1.5 0 0 1 3 0V11V4.5a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v8c0 4-2.7 7-6.5 7-2.7 0-4.3-1.3-5.5-3.5L4 14a1.5 1.5 0 0 1 2.5-1.5z'),
  lock: line('M8 11V8a4 4 0 0 1 8 0v3') + fill('M5.5 11h13v9.5h-13z') + dot(12, 15.5, 1.3),
  time: ring(12, 13, 8) + line('M12 9v4l3 2M10 3h4'),
  sound: fill('M3.5 9.5H7l5-4v13l-5-4H3.5z') + line('M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11'),
  mute: fill('M3.5 9.5H7l5-4v13l-5-4H3.5z') + line('M15.5 9.5l5 5M20.5 9.5l-5 5'),
  upgrade: line('M12 20V5M6 11l6-6 6 6'),
  orb: dot(12, 12, 7) + '<circle cx="9.5" cy="9.5" r="2" fill="#fff" fill-opacity=".45" stroke="none"/>',
  damage: fill('M12 2.5l2 5 5-2.5-2.5 5 5 2-5 2 2.5 5-5-2.5-2 5-2-5-5 2.5 2.5-5-5-2 5-2L5 5l5 2.5z'),
  range: ring(12, 12, 8.5) + ring(12, 12, 4.5) + dot(12, 12, 1.5),
  link: line('M10 14l4-4M9.5 17.5l-1 1a3.5 3.5 0 0 1-5-5l3-3a3.5 3.5 0 0 1 5 0M14.5 6.5l1-1a3.5 3.5 0 0 1 5 5l-3 3a3.5 3.5 0 0 1-5 0'),
  heal: fill('M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z'),
  champion: fill('M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z'),

  // build menus and spells
  buildings: fill('M4 11l8-6.5 8 6.5v9.5H4z') + line('M10 20.5V15h4v5.5'),
  towers: fill('M6.5 21V10H5V4h3v2.5h2.5V4h3v2.5H16V4h3v6h-1.5v11z') + line('M12 13.5v3'),
  traps: SPIKES,
  firebolt: disc(15, 9, 4.5) + ring(15, 9, 4.5) + line('M11.5 12.5 4 20M10 9.5 5.5 12M14.5 13.5 12 18'),
  cavein: line('M3 4h18M9 5.5v1.5M15.5 5.5v4') + fill('M7 8.5l3-1 1.5 2.5-1 3H7.5L6 10.5zM13 13.5l3.5-1 2 3-1.5 3h-3l-1.5-2.5z'),
  snare: ring(12, 12, 8.5) + fill('M12 7.5l4 7h-8z') + line('M12 2v3M12 19v3M2 12h3M19 12h3'),
  unveil: ring(12, 12, 9.5) + fill('M4.5 12C6.5 8.8 9 7.5 12 7.5s5.5 1.3 7.5 4.5c-2 3.2-4.5 4.5-7.5 4.5s-5.5-1.3-7.5-4.5z') + dot(12, 12, 2),
  reclaim: fill('M8 9l3.5 5-3.5 5-3.5-5z') + line('M10.5 6.5A7 7 0 0 1 19.5 12M19.5 12l1.5-3.5M19.5 12l-3.5-1'),
  deluge: fill('M6.5 13a3.5 3.5 0 0 1 0-7 5 5 0 0 1 9.5-.5A3.75 3.75 0 0 1 17.5 13z') + line('M8 16l-1 3.5M12 16l-1 3.5M16 16l-1 3.5'),
  upheaval: fill('M3 20l4-7 3 3 3-6 3 4 5 6z') + line('M7 9l-2-3M12 6V3M17 9l2-3'),
  surge: fill('M12 2.5c1 3 4.5 4.5 4.5 8.5a4.5 4.5 0 0 1-9 0c0-2 1-3.5 2.5-4.5 0 1.5.5 2.5 1.5 3C11 7.5 11 5 12 2.5z') + line('M6 21l6-3.5 6 3.5'),
  heartfire: fill('M12 9l3 4-3 4-3-4z') + ring(12, 13, 6.5) + line('M12 2v3.5M5 5.5l2.5 2.5M19 5.5l-2.5 2.5M2.5 13h2M19.5 13h2'),

  // buildings
  burrow: fill('M2.5 19a9.5 9.5 0 0 1 19 0z') + solid('M8.5 19a3.5 4 0 0 1 7 0z'),
  storage: CRATE,
  farm: line('M3 20.5h18') + fill('M4.5 12a5.5 5 0 0 1 11 0z') + line('M8.5 12v8.5h3V12') + fill('M14 16a3.5 3 0 0 1 7 0z') + line('M17.5 16v4.5'),
  quarry: fill('M3 20.5h8v-5H3zM13 20.5h8v-5h-8zM8 15.5h8v-5H8z'),
  mine: line('M3 20.5h18M6 20.5 11 7.5M18 20.5 13 7.5M8 15h8') + ring(12, 6, 2.5) + fill('M9 20.5l1.2-3h3.6l1.2 3z'),
  relay:
    fill('M12 2.5c.8 2 3.2 3 3.2 5.5a3.2 3.2 0 0 1-6.4 0c0-1.4.8-2.2 1.4-3 .1 1 .6 1.7 1.3 1.9-.2-1.6-.1-3 .5-4.4z') +
    fill('M4.5 11h15l-2.5 4H7z') +
    line('M8.5 15l-2 6M15.5 15l2 6M12 15v6'),
  archive: fill('M3 5.5c3-1 6-.5 9 1.5 3-2 6-2.5 9-1.5v13c-3-1-6-.5-9 1.5-3-2-6-2.5-9-1.5z') + line('M12 7v13.5'),
  shrine: fill('M5 20.5h14l-2-5H7z') + fill('M12 3c1 2.5 3.5 3.5 3.5 6.5a3.5 3.5 0 0 1-7 0c0-1.5 1-2.5 1.5-3.5.2 1.2.8 2 1.6 2.2C11.4 6.5 11.4 4.6 12 3z') + line('M3 20.5h18'),
  watch: fill('M7 3.5h10l-1.5 4h-7z') + line('M9 7.5l-2 13M15 7.5l2 13M8 14h8M3 5.5h2M19 5.5h2'),
  portal: '<ellipse cx="12" cy="12" rx="6.5" ry="9" fill="currentColor" fill-opacity=".42"/>' + line('M12 16a4 4 0 1 1 4-4 2 2 0 1 1-2-2'),
  wall: WALL,
  bonetower: fill('M5 11a7 7 0 0 1 14 0c0 2.5-1.5 3.5-2 4.5V19H7v-3.5C6.5 14.5 5 13.5 5 11z') + dot(9.3, 11.5, 1.7) + dot(14.7, 11.5, 1.7) + line('M10.5 19v-2M13.5 19v-2'),
  hextower: disc(12, 10, 6.5) + ring(12, 10, 6.5) + line('M8 20.5h8l-1.5-4h-5z') + solid('M10 6l.7 1.8 1.8.7-1.8.7L10 11l-.7-1.8-1.8-.7 1.8-.7z'),
  mortar: disc(11, 14, 6.5) + ring(11, 14, 6.5) + line('M15.5 9.5l2-2M19 4v1.5M21 6h-1.5'),
  totem: fill('M8 3h8v18H8z') + line('M8 12h8M4 10l4 2M20 10l-4 2M10.5 9.5h3M10.5 15.5h1M12.5 15.5h1') + dot(10.5, 6.5, 0.9) + dot(13.5, 6.5, 0.9),
  drum: fill('M7 9.5v7c0 1.7 2.2 3 5 3s5-1.3 5-3v-7') + '<ellipse cx="12" cy="9.5" rx="5" ry="2.2" fill="currentColor" fill-opacity=".42"/>' + line('M7 11l2.5 7M12 11.7v7.8M17 11l-2.5 7M3.5 7.5a10 10 0 0 0 0 9M20.5 7.5a10 10 0 0 1 0 9'),
  geyser: fill('M4 20.5a8 3.5 0 0 1 16 0z') + line('M12 17V5.5M12 6c-2.5 0-4.5 1.5-5 4M12 6c2.5 0 4.5 1.5 5 4M8 14l-1 1.5M16 14l1 1.5'),
  magma: fill('M3 20.5l6-10h6l6 10z') + line('M12 10.5V4M9 7.5 7 4.5M15 7.5l2-3') + solid('M9 10.5l1.5 3 1.5-2 1.5 2 1.5-3z'),
  flue: fill('M5 21V10.5h6V21z') + fill('M4 10.5V7.5L7 4.5h4l4.5 2.5-1.5 2H11v1.5z') + dot(8.5, 6.5, 0.8) + line('M16.5 7l4.5-2.5M17 8.5h4.5M16.5 10l4.5 2.5M3 21h10'),
  prism: fill('M6 9.5 9.5 5h5L18 9.5 12 20z') + line('M6 9.5h12M9.5 5 12 9.5 14.5 5M12 9.5V20'),
  spear: line('M3.5 20.5 17 7') + fill('M15 5l5.5-1.5L19 9z') + line('M5 15.5l3.5 3.5M7.5 13l3.5 3.5'),
  maw: fill('M3 10.5C4 5.5 8 3.5 12 3.5s8 2 9 7z') + fill('M4 14.5h16c-1 4-4.5 6.5-8 6.5s-7-2.5-8-6.5z') + line('M6 10.5l1 2 1-2 1 2 1-2 1 2 1-2 1 2 1-2 1 2 1-2 1 2 1-2M7 14.5l1-2 1 2 1-2 1 2 1-2 1 2 1-2 1 2 1-2 1 2') + dot(15.5, 7, 1.2),
  eye: fill('M2.5 12C5 7.5 8.3 5.5 12 5.5s7 2 9.5 6.5c-2.5 4.5-5.8 6.5-9.5 6.5s-7-2-9.5-6.5z') + ring(12, 12, 3.5) + dot(12, 12, 1.5),
  spikes: SPIKES,
  tar: fill('M3 17.5c0-2 3-3 6-3s4-1 7-1 5 1 5 3-3 3.5-9 3.5-9-.5-9-2.5z') + ring(9, 10, 1.8) + ring(14.5, 7, 2.3),
  vent: fill('M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4.5 3-6.5 0 2 1 3.5 2.5 3.5C11 8.5 11 6 12 3z') + line('M4 21h16'),
  pitfall: line('M2 9.5h5M17 9.5h5') + fill('M7 9.5h10l-2 11H9z') + line('M10 20.5l.5-4M14 20.5l-.5-4M12 20.5v-5'),
  spore: line('M3 20.5h18') + fill('M6 20.5a6 6.5 0 0 1 12 0z') + dot(10, 16.5, 1) + dot(14, 15, 1) + ring(7, 8, 2) + ring(12.5, 5, 1.5) + ring(17, 9, 2.2),

  // creatures
  digling: PICK,
  gnasher: fill('M5 12.5a7 7 0 0 1 14 0V17H5z') + line('M7 7.5 5 3.5M17 7.5l2-4M7 17l1.3 2.5 1.4-2.5 1.3 2.5 1.4-2.5 1.3 2.5 1.4-2.5 1.3 2.5L17 17') + dot(9.5, 11, 1.2) + dot(14.5, 11, 1.2),
  shade: fill('M5.5 20.5V11a6.5 6.5 0 0 1 13 0v9.5l-2.2-1.8-2.1 1.8-2.2-1.8-2.2 1.8-2.1-1.8z') + dot(10, 11, 1.2) + dot(14, 11, 1.2),
  warlock: fill('M6 18 12.5 3 18 18z') + line('M3 18.5h18') + solid('M12.5 10.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z'),
  horror: fill('M5 13.5a7 7.5 0 0 1 14 0z') + line('M6.5 13.5c0 3.5-1.5 5-3 6.5M10 13.5c0 3 0 5-1 7M14 13.5c0 3 0 5 1 7M17.5 13.5c0 3.5 1.5 5 3 6.5') + dot(12, 9.5, 1.6),
  fiend: fill('M6.5 10c0-3.5 2.5-5.5 5.5-5.5s5.5 2 5.5 5.5c0 6-2.5 10-5.5 10s-5.5-4-5.5-10z') + line('M7.5 6.5C5.5 5.5 4.5 3.5 4.5 2M16.5 6.5c2-1 3-3 3-4.5M9 11l2 1M15 11l-2 1M10.5 16h3'),
  skeleton: fill('M5.5 10.5a6.5 6.5 0 0 1 13 0c0 2.5-1 4-2.5 5v3.5H8V15.5c-1.5-1-2.5-2.5-2.5-5z') + dot(9.5, 11, 1.6) + dot(14.5, 11, 1.6) + line('M10.5 19v-2M13.5 19v-2M12 13.5v1.5'),

  // heroes
  squire: fill('M12 2.5l2 2.5v10h-4V5z') + line('M7 15h10M12 15v4.5') + ring(12, 20.5, 1.2),
  archer: line('M7.5 3c7 3 7 15 0 18M7.5 3v18M4 12h16M17 9l3 3-3 3M4 12l-1.5-1.5M4 12l-1.5 1.5'),
  priest: fill('M12 2.5c.9 5 4.1 8.1 9.5 9.5-5.4 1.4-8.6 4.5-9.5 9.5-.9-5-4.1-8.1-9.5-9.5 5.4-1.4 8.6-4.5 9.5-9.5z'),
  dwarf: fill('M6 10.5a6 6 0 0 1 12 0zM6.5 10.5c0 6 2.5 9.5 5.5 10.5 3-1 5.5-4.5 5.5-10.5') + dot(10, 12.5, 1) + dot(14, 12.5, 1),
  paladin: SHIELD + line('M12 7.5v10M8.5 11h7'),
  knight: fill('M5.5 21v-9.5a6.5 6.5 0 0 1 13 0V21z') + line('M8 12.5h8M12 12.5V18M12 5V2.5c2 0 4 1 5 2.5'),
  scout: fill('M7 3.5h5v8l6 2.5c1.5.6 2 2 2 3.5v1.5H7z') + line('M2 9h3M2.5 13H5M3 17h2'),
  gryphon: fill('M2 9.5c4-.5 7.5 1.5 10 4.5 2.5-3 6-5 10-4.5-3 1.5-5 4-5.5 7.5h-9C7 13.5 5 11 2 9.5z'),
  ram: fill('M3 10.5h12.5v5H3z') + line('M15.5 9.5c3 0 5.5 1.5 5.5 3.5s-2.5 3.5-5.5 3.5M17 9.5c0-2 1.5-3 3-2.5') + ring(6, 18.5, 2) + ring(12.5, 18.5, 2),
  pillager: line('M6 21 13.5 9') + fill('M13.5 9c-2-2-1.5-5 1.5-6.5-.5 2.5 3 3 2.5 6-.5 1.5-2.5 2-4 .5z') + fill('M14 21a4.5 3.5 0 0 1 7 0z'),
  thief: fill('M8.5 7.5C5.5 10.5 4.5 13 4.5 16c0 3 3 5 7.5 5s7.5-2 7.5-5c0-3-1-5.5-4-8.5z') + line('M8.5 7.5h7M9 3.5l3 4 3-4'),
  shieldbearer: fill('M5 3.5h14v10c0 4-3 6.5-7 7.5-4-1-7-3.5-7-7.5z') + line('M5 9h14M12 3.5v17.5'),
  standardbearer: line('M6 21.5V2.5') + fill('M6 4h12.5l-3 4 3 4H6z'),
  battlemage: line('M5 21.5 14 9.5') + ring(16.5, 6.5, 3.5) + dot(16.5, 6.5, 1.3),
  salamander: line('M4 18c3 3 9 3 12-1s1-9-3-9-5 4-2 6') + fill('M14 5.5a3 2.5 0 1 1 6 0 3 2.5 0 0 1-6 0z'),
  plaguedoctor: fill('M4.5 9.5a6 6 0 0 1 11.5-2l5.5 10.5-7-3.5a6 6 0 0 1-10-5z') + ring(8.5, 9.5, 1.6) + ring(12.5, 9, 1.6),
  wraith: fill('M6 21.5V10a6 6 0 0 1 12 0v11.5l-2-2-2 2-2-2-2 2-2-2z') + dot(9.5, 10, 1.2) + dot(14.5, 10, 1.2),
  spellbreaker: fill('M5 3.5h14v10c0 4-3 6.5-7 7.5-4-1-7-3.5-7-7.5z') + line('M8.5 8.5l7 7M15.5 8.5l-7 7'),
  disruptor: ring(12, 12, 3) + line('M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.8 2.8M15.9 15.9l2.8 2.8M18.7 5.3l-2.8 2.8M8.1 15.9l-2.8 2.8'),
  burrower: fill('M2.5 19.5c2-5 5.5-7.5 9.5-7.5s7.5 2.5 9.5 7.5z') + line('M12 12V4.5M9 7.5l3-3 3 3') + dot(8, 17, 1) + dot(15.5, 16.5, 1),
  berserker: fill('M4 20 12.5 4.5 15 7l-6 13z') + line('M20 20 11.5 4.5M15 4.5h5v5'),
  golem: fill('M7 3.5h10v6H7zM4.5 10.5h15v7h-15zM7 17.5h3.5v3H7zM13.5 17.5H17v3h-3.5z') + dot(10, 6.5, 1) + dot(14, 6.5, 1),

  // wave modifiers
  armored: fill('M5 5l3.5-1.5c.8 1.5 2 2.2 3.5 2.2s2.7-.7 3.5-2.2L19 5l1.5 4.5-2 1.5v9.5h-13V11l-2-1.5z') + line('M12 6v14.5M5.5 14.5h13'),
  warded: SHIELD + solid('M12 7.5l1.1 2.9 2.9 1.1-2.9 1.1-1.1 2.9-1.1-2.9-2.9-1.1 2.9-1.1z'),
  unslowable: line('M10 14l-2.5 2.5a3 3 0 0 1-4.2-4.2L5.8 10M14 10l2.5-2.5a3 3 0 0 1 4.2 4.2L18.2 14M9 9 6.5 6.5M15 15l2.5 2.5M12 6V3M12 21v-3'),
  regenerating: line('M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 3.5v4h-4') + solid('M11 8.5h2v2.5h2.5v2H13v2.5h-2V13H8.5v-2H11z'),
  hasted: fill('M3.5 5.5 10 12l-6.5 6.5zM11.5 5.5 18 12l-6.5 6.5z') + line('M21 5.5v13'),
  shielded: ring(12, 12, 9.5) + fill('M12 6.5l4.5 1.8v3.7c0 2.7-1.9 4.7-4.5 5.4-2.6-.7-4.5-2.7-4.5-5.4V8.3z'),
  purified: fill('M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z') + line('M9.5 14.5l2 2 3.5-4'),

  // research
  era2: ring(12, 12, 8) + solid('M12 4a8 8 0 0 1 0 16 3 8 0 0 0 0-16z'),
  era3: ring(12, 12, 8) + solid('M12 4a8 8 0 0 1 0 16z'),
  era4: ring(12, 12, 8) + dot(12, 12, 8),
  tireless: line('M12 12c-2-2.7-3.8-4-5.5-4a4 4 0 0 0 0 8c1.7 0 3.5-1.3 5.5-4s3.8-4 5.5-4a4 4 0 0 1 0 8c-1.7 0-3.5-1.3-5.5-4z'),
  packs: fill('M6 9.5a6 6 0 0 1 12 0v11H6z') + line('M6 13.5h12M10 3.5h4M9.5 17h5'),
  sprout: line('M12 21v-9') + fill('M12 13C8 13 5.5 11 5.5 7c4 0 6.5 2 6.5 6zM12 11c0-4 2.5-6 6.5-6 0 4-2.5 6-6.5 6z'),
  claws: CLAWS,
  claws2: rank2(CLAWS),
  hide: HIDE,
  hide2: rank2(HIDE),
  spores: disc(8.5, 14.5, 3.5) + ring(8.5, 14.5, 3.5) + disc(15.5, 8.5, 3) + ring(15.5, 8.5, 3) + ring(16, 17, 2) + dot(5, 7, 1) + dot(10, 5, 1) + dot(20, 13, 1),
  rune: fill('M7 3h10l1 18H6z') + line('M10.5 7v10M10.5 9l3.5-2M10.5 12.5l3.5 2.5'),

  // work
  build: fill('M4 8.5 8.5 4l4 4-4.5 4.5z') + line('M10.5 10.5l9 9'),
  repair: WRENCH,
  shield: SHIELD,
  flee: line('M12 4v10') + dot(12, 19, 1.5),

  // hub
  journal: fill('M6 3h10l3 3v15H6z') + line('M9 9h7M9 13h7M9 17h4'),
  keys: fill('M3 6.5h18v11H3z') + line('M6 10h1.5M9.5 10H11M13 10h1.5M16.5 10H18M8 14h8'),
  help: ring(12, 12, 9) + line('M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17.2v.1'),
  menu: line('M5 7h14M5 12h14M5 17h14'),
};

export type IconName = keyof typeof ICONS;

/** The status glyph shown struck through for each immunity, on the scout panel and above the hero. */
const IMMUNITY_ICON: Partial<Record<Immunity, IconName>> = { poison: 'spores', stun: 'snare', root: 'snare', fire: 'vent', ground: 'tar', fear: 'totem' };

/** One glyph per kind of immunity, so stun and root show as one. */
export function immunityIcons(immunities: Immunity[]): IconName[] {
  return [...new Set(immunities.flatMap((i) => IMMUNITY_ICON[i] ?? []))];
}

const ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

/** Inline markup for an icon; it is sized by the font size around it. */
export function icon(name: IconName): string {
  return `<svg class="i" ${ATTRS} aria-hidden="true">${ICONS[name]}</svg>`;
}

/** The icon struck through, for a status effect a hero is immune to. */
export function crossedIcon(name: IconName): string {
  return `<svg class="i" ${ATTRS} aria-hidden="true">${ICONS[name]}<path d="M4 4l16 16" stroke="#ff4a4a" stroke-width="2.4"/></svg>`;
}

/** The icon as an image source in a fixed colour, for drawing onto a canvas. */
export function iconUrl(name: IconName, color: string): string {
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" color="${color}" ${ATTRS}>${ICONS[name]}</svg>`)}`;
}
