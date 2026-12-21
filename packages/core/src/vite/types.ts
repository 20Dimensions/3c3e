import type { ResolvedConfig } from "../types.js";

/**
 * Shared context state passed between Vite plugins during development and build.
 */
export interface BuildContext {
    resolvedConfig?: ResolvedConfig;
    cachedSitemap?: string;
    cachedLlms?: string;
}
