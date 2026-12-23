/**
 * Progressive enhancements for the declarative mobile popover menu and docs <dialog> drawer.
 * Core open/close behavior is handled natively via `command` / `commandfor`.
 */
export function initNavigation(): void {
  const mobilePanel = document.getElementById('mobile-nav-panel');
  if (mobilePanel) {
    const mobileQuery = window.matchMedia('(min-width: 900px)');
    mobileQuery.addEventListener('change', (event: MediaQueryListEvent) => {
      if (!event.matches) return;
      if (typeof mobilePanel.hidePopover === 'function' && mobilePanel.matches(':popover-open')) {
        mobilePanel.hidePopover();
      } else {
        mobilePanel.classList.remove('is-open');
      }
    });
  }

  const drawer = document.getElementById('docs-drawer');
  if (drawer instanceof HTMLDialogElement) {
    // Backdrop fallback for browsers without native `closedby="any"` + close after in-page anchor jump.
    drawer.addEventListener('click', (event: MouseEvent) => {
      if (event.target === drawer) {
        drawer.close();
        return;
      }
      if (event.target instanceof Element && event.target.closest('a[href*="#"]')) {
        drawer.close();
      }
    });

    const desktopQuery = window.matchMedia('(min-width: 960px)');
    desktopQuery.addEventListener('change', (event: MediaQueryListEvent) => {
      if (event.matches && drawer.open) drawer.close();
    });
  }
}
