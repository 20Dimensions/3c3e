function activateTab(tabs: HTMLElement[], nextTab: HTMLElement): void {
  for (const tab of tabs) {
    const isActive = tab === nextTab;
    tab.setAttribute('aria-selected', String(isActive));
    tab.setAttribute('tabindex', isActive ? '0' : '-1');
    const panelId = tab.getAttribute('aria-controls');
    if (panelId) {
      const panel = document.getElementById(panelId);
      if (panel) {
        if (isActive) {
          panel.removeAttribute('hidden');
          panel.setAttribute('tabindex', '0');
        } else {
          panel.setAttribute('hidden', 'until-found');
          panel.setAttribute('tabindex', '-1');
        }
      }
      if (isActive) {
        const copy = tab.closest('[data-tabs-root]')?.querySelector('button[command="--copy"]');
        const source = panel?.querySelector('code');
        if (copy && source?.id) copy.setAttribute('commandfor', source.id);
      }
    }
  }
}

/**
 * Initializes accessible tab panels with `hidden="until-found"` find-in-page support.
 * Guardrail category filtering is handled purely with CSS `:has()` and native radio inputs.
 */
export function initTabs(): void {
  const roots = document.querySelectorAll('[data-tabs-root]');
  for (const root of roots) {
    const tabs = [...root.querySelectorAll<HTMLElement>('[role="tab"]')];
    if (tabs.length === 0) continue;

    for (const tab of tabs) {
      tab.addEventListener('click', () => activateTab(tabs, tab));
      tab.addEventListener('keydown', (event: KeyboardEvent) => {
        const index = tabs.indexOf(tab);
        let nextIndex = -1;
        if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = tabs.length - 1;
        if (nextIndex === -1) return;
        event.preventDefault();
        tabs[nextIndex].focus();
        activateTab(tabs, tabs[nextIndex]);
      });

      const panelId = tab.getAttribute('aria-controls');
      const panel = panelId ? document.getElementById(panelId) : null;
      if (panel) {
        panel.addEventListener('beforematch', () => activateTab(tabs, tab));
      }
    }
  }
}
