/**
 * Mobile header navigation and docs sidebar drawer toggles.
 */
export function initNavigation() {
  const mobileBtn = document.querySelector('[data-mobile-nav-toggle]');
  const mobilePanel = document.getElementById('mobile-nav-panel');
  if (mobileBtn && mobilePanel) {
    mobileBtn.addEventListener('click', () => {
      const isExpanded = mobileBtn.getAttribute('aria-expanded') === 'true';
      mobileBtn.setAttribute('aria-expanded', String(!isExpanded));
      mobilePanel.hidden = isExpanded;
    });
  }

  const drawerBtn = document.querySelector('[data-docs-drawer-toggle]');
  const sidebar = document.getElementById('docs-sidebar-nav');
  if (drawerBtn && sidebar) {
    drawerBtn.addEventListener('click', () => {
      const isExpanded = drawerBtn.getAttribute('aria-expanded') === 'true';
      drawerBtn.setAttribute('aria-expanded', String(!isExpanded));
      sidebar.classList.toggle('is-open', !isExpanded);
    });

    sidebar.addEventListener('click', (event) => {
      if (event.target instanceof Element && event.target.closest('a') && sidebar.classList.contains('is-open')) {
        drawerBtn.setAttribute('aria-expanded', 'false');
        sidebar.classList.remove('is-open');
      }
    });
  }

  const switcher = document.querySelector('[data-docs-switcher]');
  if (switcher instanceof HTMLSelectElement) {
    switcher.addEventListener('change', () => {
      if (switcher.value && switcher.value !== window.location.pathname) {
        window.location.assign(switcher.value);
      }
    });
  }
}
