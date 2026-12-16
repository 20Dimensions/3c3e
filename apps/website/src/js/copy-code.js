/**
 * Progressive clipboard copy buttons for code panels.
 */
export function initCopyButtons() {
  const buttons = document.querySelectorAll('[data-copy-target]');
  for (const btn of buttons) {
    btn.addEventListener('click', async () => {
      const targetId = btn.getAttribute('data-copy-target');
      const targetEl = targetId ? document.getElementById(targetId) : null;
      if (!targetEl) return;

      const text = targetEl.textContent?.trim() ?? '';
      if (!text) return;

      try {
        await navigator.clipboard.writeText(text);
        btn.classList.add('is-copied');
        const live = btn.closest('.code-panel')?.querySelector('[data-copy-live]');
        if (live) live.textContent = live.dataset.copyLive;

        window.setTimeout(() => {
          btn.classList.remove('is-copied');
          if (live) live.textContent = '';
        }, 1600);
      } catch {
        // Ignore clipboard denial in restricted contexts
      }
    });
  }
}
