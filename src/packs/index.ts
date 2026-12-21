import {
  parseScenarioPack,
  type ScenarioPack,
} from '../domain/schema/scenarioPack';
import desk01Raw from './desk01-going-short.json';
import desk02Raw from './desk02-cost-of-carry.json';
import desk03Raw from './desk03-margin-survival.json';
import desk04Raw from './desk04-full-desk.json';
import career52Raw from './career-52.json';

const RAW_BUNDLED_PACKS: readonly unknown[] = [
  desk01Raw,
  desk02Raw,
  desk03Raw,
  desk04Raw,
  career52Raw,
];

function validateBundledPack(raw: unknown): ScenarioPack {
  const parsed = parseScenarioPack(raw);
  if (!parsed.ok) {
    const details = parsed.errors
      .map((e) => `${e.path}: ${e.message}`)
      .join('; ');
    throw new Error(`Invalid bundled ScenarioPack: ${details}`);
  }
  return parsed.data;
}

export const BUNDLED_PACKS: readonly ScenarioPack[] =
  RAW_BUNDLED_PACKS.map(validateBundledPack);

const PACKS_BY_ID: ReadonlyMap<string, ScenarioPack> = new Map(
  BUNDLED_PACKS.map((pack) => [pack.packId, pack]),
);

export function getPackById(packId: string): ScenarioPack | undefined {
  return PACKS_BY_ID.get(packId);
}
