import { playSfx } from './audio/bus';

const hoverDelay = 60;

export function bindTableInput(root: HTMLElement) {
  let pressed: HTMLButtonElement | null = null;
  let hovered: HTMLButtonElement | null = null;
  let hoverTimer: number | undefined;

  let lightFrame = 0;
  let lightX = .5;
  let lightY = .5;
  function light(event: PointerEvent) {
    lightX = event.clientX / Math.max(1, innerWidth);
    lightY = event.clientY / Math.max(1, innerHeight);
    if (lightFrame) return;
    lightFrame = requestAnimationFrame(() => {
      lightFrame = 0;
      root.style.setProperty('--light-x', lightX.toFixed(3));
      root.style.setProperty('--light-y', lightY.toFixed(3));
    });
  }
  const buttonAt = (event: PointerEvent) => event.target instanceof Element
    ? event.target.closest<HTMLButtonElement>('button:enabled') : null;
  const release = () => {
    if (pressed) delete pressed.dataset.pressed;
    pressed = null;
  };
  const leave = () => {
    clearTimeout(hoverTimer);
    if (hovered) delete hovered.dataset.hovered;
    hovered = null;
  };
  function down(event: PointerEvent) {
    release();
    if (event.button !== 0) return;
    pressed = buttonAt(event);
    if (pressed) pressed.dataset.pressed = 'true';
  }
  function over(event: PointerEvent) {
    const button = buttonAt(event);
    if (event.pointerType === 'touch' || hovered === button) return;
    leave();
    if (!button) return;
    hovered = button;
    hoverTimer = window.setTimeout(() => {
      if (!button.isConnected || button.matches(':disabled')) return;
      button.dataset.hovered = 'true';
      playSfx('ui.hover');
    }, hoverDelay);
  }
  function out(event: PointerEvent) {
    if (!hovered || (event.relatedTarget instanceof Node && hovered.contains(event.relatedTarget))) return;
    leave();
  }
  function move(event: PointerEvent) {
    light(event);
    if (!hovered?.dataset.hovered || !hovered.classList.contains('hand-card')) return;
    const rect = hovered.getBoundingClientRect();
    hovered.style.setProperty('--shine-x', ((event.clientX - rect.left) / rect.width * 100) + '%');
    hovered.style.setProperty('--tilt-x', ((event.clientX - rect.left) / rect.width * 2 - 1).toFixed(3));
    hovered.style.setProperty('--tilt-y', ((event.clientY - rect.top) / rect.height * 2 - 1).toFixed(3));
    hovered.style.setProperty('--shine-y', ((event.clientY - rect.top) / rect.height * 100) + '%');
  }
  const controller = new AbortController();
  const options = {capture:true, passive:true, signal:controller.signal};
  root.addEventListener('pointerdown', down, options);
  root.addEventListener('pointerover', over, options);
  root.addEventListener('pointerout', out, options);
  root.addEventListener('pointermove', move, options);
  window.addEventListener('pointerup', release, options);
  window.addEventListener('pointercancel', release, options);
  window.addEventListener('blur', release, options);
  return () => {controller.abort(); cancelAnimationFrame(lightFrame); release(); leave();};
}
