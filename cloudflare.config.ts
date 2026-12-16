// The static site is built separately, then passed to cf deploy.
export default {
  worker: {
    name: '3c3e',
    compatibilityDate: '2026-10-01',
    workersDev: true,
    assets: { htmlHandling: 'auto-trailing-slash', notFoundHandling: '404-page' },
  },
};
