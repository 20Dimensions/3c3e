const resetTimers = new WeakMap();
const lastAnnouncements = new WeakMap();

function announce(live, message) {
  if (!live || !message) return;
  const previous = lastAnnouncements.get(live);
  // Alternate trailing NBSP when repeating identical text so VoiceOver re-announces.
  const next = previous === message ? `${message}\u00A0` : message;
  lastAnnouncements.set(live, next);
  live.textContent = next;
}

/**
 * Delegated Invoker Command handler for `command="--copy"`.
 * `command` events do not bubble, so listen in the capture phase.
 */
export function initCopyButtons() {
  document.addEventListener(
    'command',
    async (event) => {
      if (event.command !== '--copy') return;
      const targetEl = event.target;
      const btn = event.source;
      if (!(targetEl instanceof Element) || !(btn instanceof Element)) return;

      const raw = 'value' in targetEl ? targetEl.value : targetEl.textContent;
      const text = String(raw ?? '').trim();
      if (!text) return;

      const live = btn
        .closest('.code-panel, .beta-install, .faq-form-actions')
        ?.querySelector('[data-copy-live]');

      const existingTimer = resetTimers.get(btn);
      if (existingTimer) window.clearTimeout(existingTimer);

      try {
        await navigator.clipboard.writeText(text);
        btn.classList.add('is-copied');
        announce(live, live?.dataset.copyLive);

        const timer = window.setTimeout(() => {
          btn.classList.remove('is-copied');
          if (live) live.textContent = '';
          resetTimers.delete(btn);
        }, 1600);
        resetTimers.set(btn, timer);
      } catch {
        btn.classList.remove('is-copied');
        if (targetEl instanceof HTMLTextAreaElement || targetEl instanceof HTMLInputElement) {
          targetEl.select();
        } else {
          window.getSelection()?.selectAllChildren(targetEl);
        }
        announce(live, live?.dataset.copyFailed);
      }
    },
    true
  );
}
