import { useEffect, useLayoutEffect, useRef } from 'react';

const useLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const gap = 10;

export function useCardDetailPosition(cardId: number | null) {
  const ref = useRef<HTMLElement>(null);
  useLayout(() => {
    if (cardId === null) return;
    const panel = ref.current;
    const table = panel?.closest('.table-page') ?? document.body;
    const anchor = table.querySelector<HTMLElement>(
      '.hand-card[data-card-id="' + cardId + '"], .reserved-cards button[data-card-id="' + cardId + '"]');
    const decision = document.querySelector<HTMLElement>('.decision');
    if (!panel || !anchor) return;
    function place() {
      if (!panel || !anchor) return;
      const card = anchor.getBoundingClientRect();
      const handTop = anchor.closest('.hand')?.getBoundingClientRect().top;
      const width = Math.min(340, innerWidth - gap * 2);
      panel.style.width = width + 'px';
      panel.style.maxHeight = 'none';
      const natural = panel.scrollHeight || 320;

      const zone = decision?.getBoundingClientRect();
      const avoidZone = !!zone && zone.left > gap + width + gap;
      const maxRight = avoidZone ? Math.min(innerWidth - gap, zone!.left - gap) : innerWidth - gap;
      const left = Math.max(gap, Math.min(card.left + card.width / 2 - width / 2, maxRight - width));

      const anchorTop = handTop === undefined ? card.top : Math.min(card.top, handTop);
      const aboveBottom = anchorTop - gap;
      const belowTop = card.bottom + gap;
      const spaceAbove = aboveBottom - gap;
      const spaceBelow = innerHeight - gap - belowTop;
      const above = spaceAbove >= Math.min(natural, 220) || spaceAbove >= spaceBelow;
      const available = Math.max(120, above ? spaceAbove : spaceBelow);
      const height = Math.min(natural, available);
      Object.assign(panel.style, {
        left: left + 'px',
        top: above ? 'auto' : belowTop + 'px',
        bottom: above ? Math.max(gap, innerHeight - aboveBottom) + 'px' : 'auto',
        maxHeight: height + 'px',
      });
      panel.dataset.positioned = 'true';
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    observer.observe(panel);
    window.addEventListener('resize', place);
    const onScroll = (event: Event) => { if (!panel.contains(event.target as Node)) place(); };
    window.addEventListener('scroll', onScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [cardId]);
  return ref;
}
