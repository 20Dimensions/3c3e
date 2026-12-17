# Bilingual example

This example uses Core from the local npm workspace. It demonstrates two routes, English and German translations and localized links. See [usage rights](./LICENSE).

To try the Public Beta, run the following from the repository root with Node 24.

```sh
npm ci
npm run build
npm run dev:starter
```

Change the domain in `apps/starter/vite.config.js` before deploying. Run `npm run build:starter` to generate `apps/starter/dist`.

For a standalone project, copy this directory without build outputs or dependencies. Keep LICENSE, then run `npm install` and `npm run dev` in your copy. The package manifest pins the exact Core beta.
