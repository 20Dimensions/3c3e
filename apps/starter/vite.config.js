import { defineConfig } from 'vite';
import { liquidSitePlugin } from '@20dimensions/3c3e/vite';

export default defineConfig({
  plugins: [
    liquidSitePlugin({
      domain: 'https://example.com',
      defaultLanguage: 'en',
      strictLinks: true,
      checkAnchors: true,
      checkHead: true,
      checkHeadings: true,
    }),
  ],
});
