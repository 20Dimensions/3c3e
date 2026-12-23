import { isInvokerCommandEvent } from './invokers-fallback';

type ColorScheme = 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';

function getSystemScheme(): ColorScheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredScheme(): ColorScheme | null {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function applyMetaScheme(scheme: ColorScheme | null): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta) return;
  meta.setAttribute('content', scheme === 'light' || scheme === 'dark' ? scheme : 'light dark');
}

/**
 * Two-state color-scheme toggle driven by `command="--toggle-theme" commandfor="color-scheme-meta"`:
 * toggles between system-default ("light dark") and explicit opposite override.
 */
export function initThemeToggle(): void {
  const meta = document.getElementById('color-scheme-meta');
  if (!meta) return;

  meta.addEventListener('command', (event: Event) => {
    if (!isInvokerCommandEvent(event) || event.command !== '--toggle-theme') return;
    const rendered = getStoredScheme() ?? getSystemScheme();
    const target: ColorScheme = rendered === 'dark' ? 'light' : 'dark';
    const system = getSystemScheme();

    try {
      if (target === system) {
        localStorage.removeItem(STORAGE_KEY);
        applyMetaScheme(null);
      } else {
        localStorage.setItem(STORAGE_KEY, target);
        applyMetaScheme(target);
      }
    } catch {
      applyMetaScheme(target);
    }
  });

  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    const next: ColorScheme | null =
      event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : null;
    applyMetaScheme(next);
  });
}
