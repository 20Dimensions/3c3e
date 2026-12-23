/**
 * Lightweight, zero-dependency fallback for the HTML Invoker Commands API
 * (`command` + `commandfor`) and Popover toggle syncing on older browsers.
 * Exits immediately when native Invoker Commands support is available.
 */
function dispatchCommandEvent(target, source, command) {
  const event = new Event('command', { bubbles: false, cancelable: true });
  Object.defineProperties(event, {
    command: { value: command, enumerable: true },
    source: { value: source, enumerable: true },
  });
  return target.dispatchEvent(event);
}

function setPopoverExpanded(id, expanded) {
  for (const trigger of document.querySelectorAll('button[command="toggle-popover"][commandfor]')) {
    if (trigger.getAttribute('commandfor') === id) {
      trigger.setAttribute('aria-expanded', String(expanded));
    }
  }
}

export function initInvokersFallback() {
  const hasNativeCommands =
    typeof HTMLButtonElement !== 'undefined' && 'commandForElement' in HTMLButtonElement.prototype;
  if (hasNativeCommands) return;

  const hasNativePopover =
    typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;

  // Keep aria-expanded synced on popover invokers when falling back from native Invoker Commands.
  const popovers = [...document.querySelectorAll('[popover][id]')];
  for (const popover of popovers) {
    setPopoverExpanded(popover.id, hasNativePopover ? popover.matches(':popover-open') : popover.classList.contains('is-open'));
    if (hasNativePopover) {
      popover.addEventListener('toggle', (event) => {
        setPopoverExpanded(popover.id, event.newState === 'open');
      });
    }
  }

  const closeFallbackPopovers = (except) => {
    for (const popover of popovers) {
      if (popover === except || !popover.classList.contains('is-open')) continue;
      popover.classList.remove('is-open');
      setPopoverExpanded(popover.id, false);
    }
  };

  if (!hasNativePopover && popovers.length > 0) {
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeFallbackPopovers(null);
    });
    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('button[command="toggle-popover"][commandfor]') || target.closest('[popover]')) return;
      closeFallbackPopovers(null);
    });
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const button = event.target.closest('button[command][commandfor]');
    if (!(button instanceof HTMLButtonElement) || button.disabled) return;

    const command = button.getAttribute('command');
    const targetId = button.getAttribute('commandfor');
    if (!command || !targetId) return;

    const target = document.getElementById(targetId);
    if (!target) return;

    if (command.startsWith('--')) {
      event.preventDefault();
      dispatchCommandEvent(target, button, command);
      return;
    }

    if (command === 'show-modal' && target instanceof HTMLDialogElement) {
      event.preventDefault();
      if (!target.open && dispatchCommandEvent(target, button, command)) {
        target.showModal();
      }
      return;
    }

    if (command === 'close' && target instanceof HTMLDialogElement) {
      event.preventDefault();
      if (target.open && dispatchCommandEvent(target, button, command)) {
        target.close();
      }
      return;
    }

    if (command === 'toggle-popover') {
      event.preventDefault();
      if (!dispatchCommandEvent(target, button, command)) return;
      if (hasNativePopover && typeof target.togglePopover === 'function') {
        target.togglePopover({ source: button });
      } else {
        const nextOpen = !target.classList.contains('is-open');
        closeFallbackPopovers(nextOpen ? target : null);
        target.classList.toggle('is-open', nextOpen);
        setPopoverExpanded(target.id, nextOpen);
      }
    }
  });
}
