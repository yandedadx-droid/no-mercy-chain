import { memo, type CSSProperties } from 'react';
import type { Card } from '../app';
import { useI18n } from '../i18n';
import { localizedCardName } from '../i18n/tableCards';
import { cardUrl } from './cardAssets';
import { CardFace } from './cards';

interface Slot {
  card: Card; index:number; ordinal:number;
  legal:boolean; response:boolean; power:boolean; dim:boolean; inspected:boolean;
  selected:boolean; carry:boolean; shake:boolean; pressed:boolean; peek:boolean; reason:string;
}

export const HandCard = memo(function HandCard(slot:Slot) {
  const {card,index,ordinal} = slot;
  const {t, locale} = useI18n();
  const name = localizedCardName(locale, card);
  return <button className="hand-card" style={{'--i':index} as CSSProperties}
    data-response={slot.response} data-power={slot.power || undefined} data-black={card.color === null || undefined} data-card-id={card.id}
    data-legal={slot.legal} data-dim={slot.dim} data-inspected={slot.inspected || undefined}
    data-selected={slot.selected || undefined} data-carry={slot.carry || undefined}
    data-shake={slot.shake || undefined} aria-label={name} aria-pressed={slot.pressed}
    title={name + ' · ' + t(`description.${card.kind}`) + (slot.reason && ' · ' + slot.reason)}>
    <CardFace card={card}/>{slot.peek && <img className="peek-back" src={cardUrl('back')} alt=""/>}
    {ordinal > 0 && <b className="pick-index">{ordinal}</b>}
  </button>;
});
