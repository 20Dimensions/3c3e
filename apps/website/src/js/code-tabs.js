function activateTab(tabs, nextTab) {
  for (const tab of tabs) {
    const isActive = tab === nextTab;
    tab.setAttribute('aria-selected', String(isActive));
    tab.setAttribute('tabindex', isActive ? '0' : '-1');
    const panelId = tab.getAttribute('aria-controls');
    if (panelId) {
      const panel = document.getElementById(panelId);
      if (panel) panel.hidden = !isActive;
      if (isActive) {
        const copy = tab.closest('[data-tabs-root]')?.querySelector('[data-copy-target]');
        const source = panel?.querySelector('code');
        if (copy && source?.id) copy.dataset.copyTarget = source.id;
      }
    }
  }
}

function initTabLists() {
  const roots = document.querySelectorAll('[data-tabs-root]');
  for (const root of roots) {
    const tabs = [...root.querySelectorAll('[role="tab"]')];
    if (tabs.length === 0) continue;

    for (const tab of tabs) {
      tab.addEventListener('click', () => activateTab(tabs, tab));
      tab.addEventListener('keydown', (event) => {
        const index = tabs.indexOf(tab);
        let nextIndex = -1;
        if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
        if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
        if (nextIndex === -1) return;
        event.preventDefault();
        tabs[nextIndex].focus();
        activateTab(tabs, tabs[nextIndex]);
      });
    }
  }
}

function initGuardrailFilters() {
  const bar = document.querySelector('[data-guardrail-filters]');
  const grid = document.querySelector('[data-guardrail-grid]');
  if (!bar || !grid) return;

  const buttons = [...bar.querySelectorAll('[data-filter]')];
  const rules = [...grid.querySelectorAll('[data-category]')];
  bar.hidden = false;

  for (const btn of buttons) {
    btn.addEventListener('click', () => {
      const filter = btn.getAttribute('data-filter');
      for (const b of buttons) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      for (const rule of rules) {
        const match = filter === 'all' || rule.getAttribute('data-category') === filter;
        rule.hidden = !match;
      }
    });
  }
}

/**
 * Initializes accessible tab panels and guardrail category filters.
 */
export function initTabsAndFilters() {
  initTabLists();
  initGuardrailFilters();
}
