import { initInvokersFallback } from './invokers-fallback.js';
import { initThemeToggle } from './theme-toggle.js';
import { initTabs } from './code-tabs.js';
import { initCopyButtons } from './copy-code.js';
import { initNavigation } from './docs-nav.js';
import { initForms } from './forms.js';

initInvokersFallback();
initThemeToggle();
initTabs();
initCopyButtons();
initNavigation();
initForms();

// TODO: Add client-side Cmd+K documentation search using a native <dialog> for v2
