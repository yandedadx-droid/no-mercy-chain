import { useI18n } from '../i18n';
import { localizedCardName } from '../i18n/tableCards';
import { cardImageKey, type Card } from '../app';

import { decisionCopy } from './tableCopy';
import { memo } from 'react';

export function ColorCorner({color}: {color:string | null}) {
  const {locale} = useI18n();
  if (!color || !Object.hasOwn(decisionCopy.colors,color)) return null;
  const [shape,name] = decisionCopy.colors[color as keyof typeof decisionCopy.colors];
  return <span className="card-color-corner" data-aid-color={color} aria-hidden="true">{shape}{locale === 'en' ? color : name}</span>;
}

const symbols: Partial<Record<Card['kind'], string>> = {
  counter: '↶', ban: '⊘', dodge: '✦', plus2: '+2', plus4: '+4', discardAll: '✱',
  wild6: '+6', wild10: '+10', parry4: '↶+4', parry8: '↶+8', verdict: '?',
  wildDiscard: '✱', lastStand: '↯', deathEye: '◉',
};

function cardSymbol(card: Card) {
  return card.value !== null ? String(card.value) : symbols[card.kind] ?? '•';
}

export const CardFace = memo(function CardFace({card}: {card: Card}) {
  const {locale, t} = useI18n();
  const symbol = cardSymbol(card);
  return <>
    <img className="face" src={import.meta.env.BASE_URL + 'cards/' + cardImageKey(card) + '.jpg'}
      alt={localizedCardName(locale,card)} title={localizedCardName(locale,card) + ' · ' + t(`description.${card.kind}`)} draggable={false} />
    <span className="card-symbol-layer" data-card-symbol={symbol} aria-hidden="true">{symbol}</span>
    <ColorCorner color={card.color}/>
  </>;
});
