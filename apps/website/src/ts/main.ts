import { initInvokersFallback } from './invokers-fallback';
import { initThemeToggle } from './theme-toggle';
import { initTabs } from './code-tabs';
import { initCopyButtons } from './copy-code';
import { initNavigation } from './docs-nav';
import { initForms } from './forms';
import { initHeroParallax } from './hero-parallax';

initInvokersFallback();
initThemeToggle();
initTabs();
initCopyButtons();
initNavigation();
initForms();
initHeroParallax();

// TODO: Add client-side Cmd+K documentation search using a native <dialog> for v2
