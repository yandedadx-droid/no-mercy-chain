import { useCallback, useRef } from 'react';

export class FrameQuality {
  level: 'full' | 'light' = 'full';
  private previous?: number;
  private started = 0;
  private slow = 0;
  private healthyWindows = 0;
  private slowWindows = 0;

  resetWindow() {
    this.previous = undefined;
    this.slow = this.healthyWindows = this.slowWindows = 0;
  }

  sample(frame: number) {
    if (this.previous === undefined) this.started = frame;
    else if (frame - this.previous > 24) this.slow++;
    this.previous = frame;
    if (frame - this.started >= 1000) {
      this.slowWindows = this.slow > 0 ? this.slowWindows + 1 : 0;
      if (this.slow >= 4 || this.slowWindows >= 3) this.level = 'light';
      this.healthyWindows = this.slow === 0 ? this.healthyWindows + 1 : 0;
      if (this.healthyWindows >= 12) this.level = 'full';
      this.slow = 0;
      this.started = frame;
    }
    return this.level;
  }
}

export function useTableQuality() {
  const stop = useRef<() => void>(undefined);
  return useCallback((node: HTMLElement | null) => {
    stop.current?.();
    stop.current = undefined;
    if (!node) return;
    const quality = new FrameQuality();
    node.dataset.quality = quality.level;
    let next = 0;
    function sample(frame: number) {
      const before = quality.level;
      const after = quality.sample(frame);
      if (before !== after) node!.dataset.quality = after;
      next = requestAnimationFrame(sample);
    }
    function visibility() {
      cancelAnimationFrame(next);
      quality.resetWindow();
      node!.toggleAttribute('data-effects-hidden',document.hidden);
      if (!document.hidden) next = requestAnimationFrame(sample);
    }
    document.addEventListener('visibilitychange',visibility);
    visibility();
    stop.current = () => {
      document.removeEventListener('visibilitychange',visibility);
      cancelAnimationFrame(next);
    };
  }, []);
}
