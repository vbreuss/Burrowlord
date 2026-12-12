import { BUILDINGS, type UpgradeDef } from '../sim/config';
import type { BuildingKind, Unit } from '../sim/types';
import { de } from './de';
import { en, type Strings } from './en';

export type Language = 'en' | 'de';

/** Each language under its own name, in the order the menu cycles through them. */
export const LANGUAGES: Record<Language, string> = { en: 'English', de: 'Deutsch' };

const STRINGS: Record<Language, Strings> = { en, de };

let current: Language = 'en';

/** The texts of the current language. */
export function t(): Strings {
  return STRINGS[current];
}

export function language(): Language {
  return current;
}

export function setLanguage(lang: Language): void {
  current = lang;
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && value in LANGUAGES;
}

export function unitName(u: Unit): string {
  return u.champion ? t().champions[u.champion].name : t().units[u.kind].name;
}

export function upgradeName(kind: BuildingKind, up: UpgradeDef): string {
  return t().buildings[kind].upgrades![BUILDINGS[kind].upgrades!.indexOf(up)];
}
