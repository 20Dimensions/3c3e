const STORAGE_KEY = 'color-scheme';

function getSystemScheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredScheme() {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function applyMetaScheme(scheme) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (!meta) return;
  meta.setAttribute('content', scheme === 'light' || scheme === 'dark' ? scheme : 'light dark');
}

/**
 * Two-state color-scheme toggle driven by `command="--toggle-theme" commandfor="color-scheme-meta"`:
 * toggles between system-default ("light dark") and explicit opposite override.
 */
export function initThemeToggle() {
  const meta = document.getElementById('color-scheme-meta');
  if (!meta) return;

  meta.addEventListener('command', (event) => {
    if (event.command !== '--toggle-theme') return;
    const rendered = getStoredScheme() ?? getSystemScheme();
    const target = rendered === 'dark' ? 'light' : 'dark';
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

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : null;
    applyMetaScheme(next);
  });
}
