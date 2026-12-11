import type { CardKey } from '../cardAssets';
import type { TutorialCardLabel, TutorialPlainKey } from '../../i18n/tutorial';

export type ChapterId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;
export type TutorialTag = 'active' | 'chain' | 'locked' | 'kill' | 'anytime' | 'mercy' | 'malice' | 'effect';
export type PracticeId = 'draw' | 'counter' | 'dodge' | 'kill';
export type LineTone = 'plain' | 'marker' | 'warn' | 'note';

export interface ChapterLine {
  key: TutorialPlainKey;
  tone: LineTone;
}

export interface ChapterCardTile {
  face: CardKey;
  name: TutorialCardLabel;
  lines: readonly {tag: TutorialTag; textKey: TutorialPlainKey}[];
}

export interface TutorialChapter {
  id: ChapterId;
  badge: string;
  labelKey: TutorialPlainKey;
  titleKey: TutorialPlainKey;
  lines: readonly ChapterLine[];
  cards: readonly ChapterCardTile[];
  stampKey?: TutorialPlainKey;
  practice?: PracticeId;
}

const card = (face: CardKey, name: TutorialCardLabel,
  lines: readonly {tag: TutorialTag; textKey: TutorialPlainKey}[]) => ({face, name, lines});

export const tutorialChapters: readonly TutorialChapter[] = [
  {
    id: 1, badge: '01',
    labelKey: 'tutorial.chapter.1.label',
    titleKey: 'tutorial.chapter.1.title',
    lines: [
      {key: 'tutorial.chapter.1.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.1.line.2', tone: 'plain'},
      {key: 'tutorial.chapter.1.line.3', tone: 'marker'},
      {key: 'tutorial.chapter.1.line.4', tone: 'note'},
    ],
    cards: [
      card('r5', 'num', [
        {tag: 'active', textKey: 'tutorial.rule.num.active'},
        {tag: 'chain', textKey: 'tutorial.rule.num.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.num.locked'},
      ]),
      card('b5', 'num', [
        {tag: 'active', textKey: 'tutorial.rule.num.active'},
        {tag: 'chain', textKey: 'tutorial.rule.num.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.num.locked'},
      ]),
    ],
  },
  {
    id: 2, badge: '02',
    labelKey: 'tutorial.chapter.2.label',
    titleKey: 'tutorial.chapter.2.title',
    lines: [
      {key: 'tutorial.chapter.2.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.2.line.2', tone: 'note'},
      {key: 'tutorial.chapter.2.line.3', tone: 'plain'},
    ],
    cards: [
      card('g7', 'seven', [
        {tag: 'active', textKey: 'tutorial.rule.num.active'},
        {tag: 'chain', textKey: 'tutorial.rule.num.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.num.locked'},
      ]),
      card('y0', 'zero', [
        {tag: 'active', textKey: 'tutorial.rule.num.active'},
        {tag: 'chain', textKey: 'tutorial.rule.num.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.num.locked'},
      ]),
      card('b10', 'ten', [
        {tag: 'active', textKey: 'tutorial.rule.num.active'},
        {tag: 'chain', textKey: 'tutorial.rule.num.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.num.locked'},
      ]),
    ],
  },
  {
    id: 3, badge: '03',
    labelKey: 'tutorial.chapter.3.label',
    titleKey: 'tutorial.chapter.3.title',
    lines: [
      {key: 'tutorial.chapter.3.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.3.line.2', tone: 'marker'},
      {key: 'tutorial.chapter.3.line.3', tone: 'warn'},
    ],
    cards: [
      card('r-d2', 'plus2', [
        {tag: 'active', textKey: 'tutorial.rule.plus2.active'},
        {tag: 'chain', textKey: 'tutorial.rule.plus2.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.plus2.locked'},
      ]),
      card('g-d4', 'plus4', [
        {tag: 'active', textKey: 'tutorial.rule.plus4.active'},
        {tag: 'chain', textKey: 'tutorial.rule.plus4.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.plus4.locked'},
      ]),
      card('w-d6', 'wild6', [
        {tag: 'active', textKey: 'tutorial.rule.wild6.active'},
        {tag: 'chain', textKey: 'tutorial.rule.wild6.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.wild6.locked'},
      ]),
      card('w-d10', 'wild10', [
        {tag: 'active', textKey: 'tutorial.rule.wild10.active'},
        {tag: 'chain', textKey: 'tutorial.rule.wild10.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.wild10.locked'},
      ]),
    ],
    stampKey: 'tutorial.stamp.penalty',
    practice: 'draw',
  },
  {
    id: 4, badge: '04',
    labelKey: 'tutorial.chapter.4.label',
    titleKey: 'tutorial.chapter.4.title',
    lines: [
      {key: 'tutorial.chapter.4.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.4.line.2', tone: 'plain'},
      {key: 'tutorial.chapter.4.line.3', tone: 'warn'},
    ],
    cards: [
      card('r-counter', 'counter', [
        {tag: 'active', textKey: 'tutorial.rule.counter.active'},
        {tag: 'chain', textKey: 'tutorial.rule.counter.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.counter.locked'},
      ]),
      card('b-counter', 'counter', [
        {tag: 'active', textKey: 'tutorial.rule.counter.active'},
        {tag: 'chain', textKey: 'tutorial.rule.counter.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.counter.locked'},
      ]),
    ],
    stampKey: 'tutorial.stamp.counter',
    practice: 'counter',
  },
  {
    id: 5, badge: '05',
    labelKey: 'tutorial.chapter.5.label',
    titleKey: 'tutorial.chapter.5.title',
    lines: [
      {key: 'tutorial.chapter.5.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.5.line.2', tone: 'note'},
      {key: 'tutorial.chapter.5.line.3', tone: 'warn'},
    ],
    cards: [
      card('g-ban', 'ban', [
        {tag: 'active', textKey: 'tutorial.rule.ban.active'},
        {tag: 'chain', textKey: 'tutorial.rule.ban.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.ban.locked'},
      ]),
      card('r-ban', 'ban', [
        {tag: 'active', textKey: 'tutorial.rule.ban.active'},
        {tag: 'chain', textKey: 'tutorial.rule.ban.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.ban.locked'},
      ]),
    ],
    stampKey: 'tutorial.stamp.lock',
  },
  {
    id: 6, badge: '06',
    labelKey: 'tutorial.chapter.6.label',
    titleKey: 'tutorial.chapter.6.title',
    lines: [
      {key: 'tutorial.chapter.6.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.6.line.2', tone: 'plain'},
      {key: 'tutorial.chapter.6.line.3', tone: 'note'},
    ],
    cards: [
      card('b-dodge', 'dodge', [
        {tag: 'active', textKey: 'tutorial.rule.dodge.active'},
        {tag: 'chain', textKey: 'tutorial.rule.dodge.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.dodge.locked'},
      ]),
      card('r-dodge', 'dodge', [
        {tag: 'active', textKey: 'tutorial.rule.dodge.active'},
        {tag: 'chain', textKey: 'tutorial.rule.dodge.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.dodge.locked'},
      ]),
    ],
    stampKey: 'tutorial.stamp.dodge',
    practice: 'dodge',
  },
  {
    id: 7, badge: '07',
    labelKey: 'tutorial.chapter.7.label',
    titleKey: 'tutorial.chapter.7.title',
    lines: [
      {key: 'tutorial.chapter.7.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.7.line.2', tone: 'note'},
      {key: 'tutorial.chapter.7.line.3', tone: 'warn'},
    ],
    cards: [
      card('r-discard', 'discardAll', [
        {tag: 'active', textKey: 'tutorial.rule.discard.active'},
        {tag: 'chain', textKey: 'tutorial.rule.discard.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.discard.locked'},
      ]),
      card('b-discard', 'discardAll', [
        {tag: 'active', textKey: 'tutorial.rule.discard.active'},
        {tag: 'chain', textKey: 'tutorial.rule.discard.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.discard.locked'},
      ]),
    ],
    stampKey: 'tutorial.stamp.discard',
  },
  {
    id: 8, badge: '08',
    labelKey: 'tutorial.chapter.8.label',
    titleKey: 'tutorial.chapter.8.title',
    lines: [
      {key: 'tutorial.chapter.8.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.8.line.2', tone: 'marker'},
      {key: 'tutorial.chapter.8.line.3', tone: 'note'},
    ],
    cards: [
      card('w-parry4', 'parry4', [
        {tag: 'active', textKey: 'tutorial.rule.parry4.active'},
        {tag: 'chain', textKey: 'tutorial.rule.parry4.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.parry4.locked'},
      ]),
      card('w-parry8', 'parry8', [
        {tag: 'active', textKey: 'tutorial.rule.parry8.active'},
        {tag: 'chain', textKey: 'tutorial.rule.parry8.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.parry8.locked'},
      ]),
    ],
    stampKey: 'tutorial.stamp.parry',
  },
  {
    id: 9, badge: '09',
    labelKey: 'tutorial.chapter.9.label',
    titleKey: 'tutorial.chapter.9.title',
    lines: [
      {key: 'tutorial.chapter.9.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.9.line.2', tone: 'note'},
      {key: 'tutorial.chapter.9.line.3', tone: 'note'},
    ],
    cards: [
      card('w-verdict', 'verdict', [
        {tag: 'active', textKey: 'tutorial.rule.verdict.active'},
        {tag: 'chain', textKey: 'tutorial.rule.verdict.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.verdict.locked'},
      ]),
    ],
    stampKey: 'tutorial.stamp.verdict',
  },
  {
    id: 10, badge: '10',
    labelKey: 'tutorial.chapter.10.label',
    titleKey: 'tutorial.chapter.10.title',
    lines: [
      {key: 'tutorial.chapter.10.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.10.line.2', tone: 'plain'},
      {key: 'tutorial.chapter.10.line.3', tone: 'warn'},
    ],
    cards: [
      card('w-discard', 'wildDiscard', [
        {tag: 'active', textKey: 'tutorial.rule.wildDiscard.active'},
        {tag: 'chain', textKey: 'tutorial.rule.wildDiscard.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.wildDiscard.locked'},
      ]),
    ],
    stampKey: 'tutorial.stamp.wild',
  },
  {
    id: 11, badge: '11',
    labelKey: 'tutorial.chapter.11.label',
    titleKey: 'tutorial.chapter.11.title',
    lines: [
      {key: 'tutorial.chapter.11.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.11.line.2', tone: 'warn'},
      {key: 'tutorial.chapter.11.line.3', tone: 'plain'},
    ],
    cards: [
      card('w-laststand', 'lastStand', [
        {tag: 'active', textKey: 'tutorial.rule.lastStand.active'},
        {tag: 'chain', textKey: 'tutorial.rule.lastStand.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.lastStand.locked'},
        {tag: 'kill', textKey: 'tutorial.rule.lastStand.kill'},
      ]),
    ],
    stampKey: 'tutorial.stamp.lastStand',
  },
  {
    id: 12, badge: '12',
    labelKey: 'tutorial.chapter.12.label',
    titleKey: 'tutorial.chapter.12.title',
    lines: [
      {key: 'tutorial.chapter.12.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.12.line.2', tone: 'warn'},
      {key: 'tutorial.chapter.12.line.3', tone: 'plain'},
    ],
    cards: [
      card('w-deatheye', 'deathEye', [
        {tag: 'active', textKey: 'tutorial.rule.deathEye.active'},
        {tag: 'chain', textKey: 'tutorial.rule.deathEye.chain'},
        {tag: 'kill', textKey: 'tutorial.rule.deathEye.kill'},
      ]),
    ],
    stampKey: 'tutorial.stamp.eye',
  },
  {
    id: 13, badge: '13',
    labelKey: 'tutorial.chapter.13.label',
    titleKey: 'tutorial.chapter.13.title',
    lines: [
      {key: 'tutorial.chapter.13.line.1', tone: 'note'},
      {key: 'tutorial.chapter.13.line.2', tone: 'plain'},
      {key: 'tutorial.chapter.13.line.3', tone: 'plain'},
    ],
    cards: [
      card('coin-mercy', 'mercy', [
        {tag: 'anytime', textKey: 'tutorial.rule.mercy.anytime'},
        {tag: 'mercy', textKey: 'tutorial.rule.mercy.effect'},
      ]),
      card('coin-malice', 'malice', [
        {tag: 'anytime', textKey: 'tutorial.rule.malice.anytime'},
        {tag: 'malice', textKey: 'tutorial.rule.malice.effect'},
      ]),
    ],
    stampKey: 'tutorial.stamp.coin',
  },
  {
    id: 14, badge: '14',
    labelKey: 'tutorial.chapter.14.label',
    titleKey: 'tutorial.chapter.14.title',
    lines: [
      {key: 'tutorial.chapter.14.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.14.line.2', tone: 'plain'},
      {key: 'tutorial.chapter.14.line.3', tone: 'plain'},
      {key: 'tutorial.chapter.14.line.4', tone: 'warn'},
    ],
    cards: [
      card('r0', 'zero', [
        {tag: 'active', textKey: 'tutorial.rule.zero.active'},
        {tag: 'effect', textKey: 'tutorial.rule.zero.effect'},
      ]),
      card('g7', 'seven', [
        {tag: 'active', textKey: 'tutorial.rule.seven.active'},
        {tag: 'effect', textKey: 'tutorial.rule.seven.effect'},
      ]),
      card('b10', 'ten', [
        {tag: 'active', textKey: 'tutorial.rule.ten.active'},
        {tag: 'effect', textKey: 'tutorial.rule.ten.effect'},
      ]),
    ],
    stampKey: 'tutorial.stamp.number',
  },
  {
    id: 15, badge: '15',
    labelKey: 'tutorial.chapter.15.label',
    titleKey: 'tutorial.chapter.15.title',
    lines: [
      {key: 'tutorial.chapter.15.line.1', tone: 'plain'},
      {key: 'tutorial.chapter.15.line.2', tone: 'plain'},
      {key: 'tutorial.chapter.15.line.3', tone: 'warn'},
    ],
    cards: [
      card('b-dodge', 'dodge', [
        {tag: 'active', textKey: 'tutorial.rule.dodge.active'},
        {tag: 'chain', textKey: 'tutorial.rule.dodge.chain'},
        {tag: 'locked', textKey: 'tutorial.rule.dodge.locked'},
      ]),
      card('w-deatheye', 'deathEye', [
        {tag: 'active', textKey: 'tutorial.rule.deathEye.active'},
        {tag: 'chain', textKey: 'tutorial.rule.deathEye.chain'},
        {tag: 'kill', textKey: 'tutorial.rule.deathEye.kill'},
      ]),
      card('w-laststand', 'lastStand', [
        {tag: 'active', textKey: 'tutorial.rule.lastStand.active'},
        {tag: 'chain', textKey: 'tutorial.rule.lastStand.chain'},
        {tag: 'kill', textKey: 'tutorial.rule.lastStand.kill'},
      ]),
    ],
    stampKey: 'tutorial.stamp.kill',
    practice: 'kill',
  },
];

export function chapterAt(id: number): TutorialChapter {
  return tutorialChapters[Math.min(Math.max(Math.trunc(id), 1), tutorialChapters.length) - 1];
}
