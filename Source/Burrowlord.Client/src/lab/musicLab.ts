import { drumBeats, LAYER_START, layerGains, LEITMOTIFS, threatIntensity, type Layer } from '../audio/composer';
import { Music } from '../audio/music';
import { STYLES, type StyleName } from '../audio/style';
import type { ChampionId } from '../sim/types';

/** What each direction is listening for, so the choice is about the music rather than its settings. */
const DESCRIPTIONS: Record<StyleName, string> = {
  before: 'The current soundtrack: pluck, bell and flute over a synth pad, motifs on random beats. Threat: quickening drum, synth arpeggios.',
  piano: 'Piano carries the motif, the left hand breaks the chords; bell or flute now and then. Threat: quickening drum, synth arpeggios.',
  sparse: 'Slower, no drone, only rolled and rocking chords. Threat: quickening drum, low piano octaves, piano arpeggios, faster tempo.',
  strings: 'Piano over a slow string section instead of the synth pad. Threat: quickening drum and piano, slightly faster tempo.',
  musicbox: 'A bell-like lead over the piano, wistful and fragile. Threat: quickening drum, synth arpeggios.',
  mix: 'The game’s soundtrack. Moves on at every section change (about once a minute) from music box to piano to piano and strings, each with its own threat treatment. “Wave cleared” jumps to the next section.',
};

/** Urgencies the game produces, by the distance of the nearest raider to the heart. */
const PRESETS: [string, number][] = [
  ['Calm', 0],
  ['Wave far off', threatIntensity([70])],
  ['Closing in', threatIntensity([30])],
  ['Near', threatIntensity([15, 18, 20])],
  ['At the door', threatIntensity([2, 3, 4, 5, 6])],
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const music = new Music(() => ({ screenX: 0, screenY: 0, distance: 0, zoom: 1 }));
let style: StyleName = 'mix';
let champions: ChampionId[] = [];

function button(label: string, onClick: () => void, html = label): HTMLButtonElement {
  const b = document.createElement('button');
  b.innerHTML = html;
  b.title = label;
  b.addEventListener('click', onClick);
  return b;
}

for (const name of Object.keys(STYLES) as StyleName[]) {
  const b = button(STYLES[name].label, () => pickStyle(name), `${STYLES[name].label}<small>${DESCRIPTIONS[name]}</small>`);
  b.className = 'style';
  b.dataset.style = name;
  $('styles').append(b);
}

function pickStyle(name: StyleName): void {
  style = name;
  music.setStyle(STYLES[name]);
  for (const b of $('styles').querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', b.dataset.style === name);
}

for (const [label, value] of PRESETS) $('presets').append(button(label, () => setUrgency(value)));
for (const layer of Object.keys(LAYER_START) as Layer[]) {
  const span = document.createElement('span');
  span.textContent = layer;
  span.dataset.layer = layer;
  $('layers').append(span);
}

function setUrgency(value: number): void {
  $<HTMLInputElement>('urgency').value = String(value);
  music.setThreat(value);
  $('urgencyValue').textContent = `· ${value.toFixed(2)}`;
  const gains = layerGains(value);
  for (const span of $('layers').querySelectorAll<HTMLElement>('span')) {
    const layer = span.dataset.layer as Layer;
    if (layer === 'drums') span.textContent = `drum ${DRUM_PACE[drumBeats(value).length]}${gains.drums > 0 ? '' : ', soft'}`;
    span.classList.toggle('live', layer === 'drums' || gains[layer] > 0);
  }
  for (const b of $('presets').querySelectorAll('button')) b.classList.toggle('on', PRESETS.find(([l]) => l === b.title)![1] === value);
}

$<HTMLInputElement>('urgency').addEventListener('input', (e) => setUrgency(Number((e.target as HTMLInputElement).value)));

for (const id of Object.keys(LEITMOTIFS)) $<HTMLSelectElement>('champion').add(new Option(id, id));
$('arrive').addEventListener('click', () => {
  champions = [...new Set([...champions, $<HTMLSelectElement>('champion').value as ChampionId])];
  music.setChampions(champions);
});
$('leave').addEventListener('click', () => {
  champions = [];
  music.setChampions(champions);
});
$('cleared').addEventListener('click', () => music.resolve());

const volume = $<HTMLInputElement>('volume');
volume.value = String(music.settings.music);
volume.addEventListener('input', () => music.setVolume('music', Number(volume.value)));

const DRUM_PACE: Record<number, string> = { 2: 'each half bar', 4: 'every other beat', 8: 'every beat', 16: 'in eighths' };
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
music.onBar = (bar, intensity) => {
  const chord = bar.chord.map((m) => NAMES[m % 12]).join(' ');
  $('now').textContent = `${STYLES[style].label}${bar.style === STYLES[style] ? '' : ` → now ${bar.style.label}`}\nsection ${bar.section} · lead ${bar.lead} · chord ${chord} · drums ${bar.drums} · drone ${bar.drone ? 'on' : 'off'} · intensity ${intensity.toFixed(2)}${champions.length ? ` · leitmotifs ${champions.join(', ')}` : ''}`;
};

$('start').addEventListener('click', () => {
  music.start();
  if (music.settings.musicMuted) music.toggleMusic();
  $('start').textContent = '♪ Playing';
});

pickStyle(style);
setUrgency(0);
