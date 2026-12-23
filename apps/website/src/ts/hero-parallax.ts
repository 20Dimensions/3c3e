export function initHeroParallax(): void {
  const hero = document.querySelector<HTMLElement>('.hero-section');
  const art = document.querySelector<SVGSVGElement>('.hero-visual .terminal-art');
  if (!hero || !art) return;

  const motionQuery = window.matchMedia('(prefers-reduced-motion: no-preference)');
  const pointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  if (!motionQuery.matches || !pointerQuery.matches) return;

  let rafId = 0;
  let nextX = 0;
  let nextY = 0;

  const reset = (): void => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    art.style.setProperty('--hero-px', '0');
    art.style.setProperty('--hero-py', '0');
  };

  const apply = (): void => {
    rafId = 0;
    art.style.setProperty('--hero-px', nextX.toFixed(3));
    art.style.setProperty('--hero-py', nextY.toFixed(3));
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!motionQuery.matches || !pointerQuery.matches) return;
    const rect = hero.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const rawX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const rawY = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    nextX = Math.max(-1, Math.min(1, rawX));
    nextY = Math.max(-1, Math.min(1, rawY));

    if (!rafId) {
      rafId = window.requestAnimationFrame(apply);
    }
  };

  hero.addEventListener('pointermove', onPointerMove, { passive: true });
  hero.addEventListener('pointerleave', reset);
  window.addEventListener('blur', reset);
  motionQuery.addEventListener('change', (event) => {
    if (!event.matches) reset();
  });
}
