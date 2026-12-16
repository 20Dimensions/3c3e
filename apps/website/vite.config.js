import { defineConfig } from 'vite';
import { liquidSitePlugin } from '@20dimensions/3c3e/vite';
import { liquidImagePlugin } from '@20dimensions/3c3e-image';

export default defineConfig({
  server: {
    watch: {
      ignored: ['**/.liquid-dev/**'],
    },
  },
  plugins: [
    liquidSitePlugin({
      domain: 'https://3c3e.de',
      defaultLanguage: 'en',
      strictLinks: true,
      checkAnchors: true,
      warnDirectLinks: true,
      checkHead: true,
      checkHeadings: true,
      checkJsonLd: true,
      globals: {
        siteName: '3c3e',
        repoUrl: 'https://github.com/20Dimensions/3c3e',
        companyUrl: 'https://20dimensions.com',
        versions: {
          core: '0.2.0',
          image: '0.2.0',
          podcast: '0.1.0',
        },
      },
      plugins: [
        liquidImagePlugin({
          formats: ['avif', 'webp'],
          widths: [],
          multipliers: [1, 2],
          quality: 82,
          injectDimensions: true,
          warnUnoptimizedImages: true,
          baseDir: process.cwd(),
          presets: {
            showcase: [
              {
                media: '(max-width: 640px)',
                width: 560,
                sizes: '94vw',
                aspectRatio: '16:10',
                position: 'top',
              },
              {
                media: 'default',
                width: 880,
                sizes: '(max-width: 1024px) 92vw, 680px',
                aspectRatio: '16:10',
                position: 'top',
              },
            ],
          },
        }),
      ],
    }),
  ],
});
