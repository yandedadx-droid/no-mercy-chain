import zh from '../../docs/rules/QUICKREF.md?raw';
import en from '../../docs/rules/QUICKREF.en.md?raw';
import type { Card } from '../app';
import type { Locale } from '../i18n';

const rowNames = {
  num:['数字 0–10','Number 0–10'], counter:['反','Counter'], ban:['禁','Ban'], dodge:['闪','Dodge'],
  plus2:['+2 / +4','+2 / +4'], plus4:['+2 / +4','+2 / +4'], discardAll:['彩色弃牌','Discard All'],
  wild6:['黑 +6 / +10','Wild +6 / +10'], wild10:['黑 +6 / +10','Wild +6 / +10'],
  parry4:['弹反 +4 / +8','Wild Parry +4 / +8'], parry8:['弹反 +4 / +8','Wild Parry +4 / +8'],
  verdict:['猜牌','Verdict'], wildDiscard:['黑弃','Wild Discard'], lastStand:['背水一战','Last Stand'],
  deathEye:['死亡之眼','Death Eye'],
} as const satisfies Record<Card['kind'], readonly [string, string]>;

const legendNames = {lastStand:['背水一战','Last Stand'], deathEye:['死亡之眼','Death Eye']} as const;

interface Reference {active:string; chain:string; locked:string; kill:string | null}

function readRows(source: string, locale: Locale) {
  const page = source.split(/^## /m).find(section => /^(第 7 页|Page 7)/.test(section));
  const rows = new Map<string,{active:string; chain:string; locked:string}>();
  for (const line of page?.split('\n') ?? []) {
    if (!line.startsWith('|')) continue;
    const [name,active,chain,locked] = line.slice(1,-1).split('|').map(cell => cell.trim());
    rows.set(name,{active,chain,locked});
  }
  const cards = new Map<Card['kind'],Reference>();
  for (const kind of Object.keys(rowNames) as Card['kind'][]) {
    const name = rowNames[kind][locale === 'zh' ? 0 : 1];
    const row = rows.get(name);
    if (!row) throw Error('Missing QUICKREF row: ' + name);
    const value = ['plus4','wild10','parry8'].includes(kind) ? '$2' : '$1';
    const pair = /(\+?\d+) \/ (\+?\d+)/g;
    cards.set(kind, {...(name.includes(' / ') ? {
      active:row.active.replace(pair,value), chain:row.chain.replace(pair,value), locked:row.locked,
    } : row), kill:null});
  }
  return cards;
}

function readKillRows(source: string, locale: Locale) {
  const page = source.split(/^## /m).find(section => /^(第 4 页|Page 4)/.test(section));
  const rows = new Map<string,string>();
  for (const line of page?.split('\n') ?? []) {
    if (!line.startsWith('|')) continue;
    const cells = line.slice(1,-1).split('|').map(cell => cell.trim());
    if (cells[3]) rows.set(cells[0], cells[3]);
  }
  const cards = new Map<Card['kind'],string>();
  for (const kind of Object.keys(legendNames) as (keyof typeof legendNames)[]) {
    const name = legendNames[kind][locale === 'zh' ? 0 : 1];
    const kill = rows.get(name);
    if (!kill) throw Error('Missing QUICKREF kill row: ' + name);
    cards.set(kind,kill);
  }
  return cards;
}

function build(source: string, locale: Locale) {
  const cards = readRows(source,locale);
  for (const [kind,kill] of readKillRows(source,locale)) cards.get(kind)!.kill = kill;
  return cards;
}
const references = {zh:build(zh,'zh'), en:build(en,'en')};

export function cardReference(kind: Card['kind'], locale: Locale = 'zh') {
  return references[locale].get(kind)!;
}
