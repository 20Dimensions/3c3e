import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { liquidSitePlugin } from '@20dimensions/3c3e/vite';
import { liquidImagePlugin } from '@20dimensions/3c3e-image';

const versions: Record<string, string> = Object.fromEntries(
  ['core', 'image', 'podcast'].map((name) => {
    const manifest = new URL(`../../packages/${name}/package.json`, import.meta.url);
    const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { version: string };
    return [name, parsed.version];
  }),
);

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
      llms: {
        template: 'src/liquid/llms.txt.liquid',
        include: [
          'home',
          'docs-core',
          'packages',
          'docs-image',
          'docs-podcast',
          'compare',
          'ai-guide',
          'faq',
          'showcase',
          'license',
          'about',
        ],
      },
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
        versions,
        licenseText: readFileSync(new URL('../../LICENSE', import.meta.url), 'utf8'),
        contactEmail: 'info@chris-adels.de',
        install: {
          core: 'npm i -D @20dimensions/3c3e@beta vite',
          image: 'npm i -D @20dimensions/3c3e-image@beta liquidjs',
          podcast: 'npm i -D @20dimensions/3c3e-podcast@beta liquidjs',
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
