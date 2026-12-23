import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const source = 'apps/website/dist';
const read = (file) => readFile(join(source, file), 'utf8');
const sitemap = await read('sitemap.xml');
const terms = await readFile('LICENSE', 'utf8');
for (const [language, packages, showcase, docs, license, about, compare, aiGuide, imprint, privacy] of [
  ['de', 'pakete', 'referenzen', 'dokumentation', 'lizenz', 'ueber-uns', 'vergleich', 'ki-leitfaden', 'impressum', 'datenschutz'],
  ['en', 'packages', 'showcase', 'docs', 'license', 'about', 'compare', 'ai-guide', 'imprint', 'privacy'],
]) {
  const licenseUrl = '/' + language + '/' + license + '/';
  const installs = new Map([
    ['', '3c3e'], [docs, '3c3e'],
    [packages + '/image', '3c3e-image'], [packages + '/podcast', '3c3e-podcast'],
  ]);
  const noindexRoutes = new Set([imprint, privacy]);
  for (const route of [...installs.keys(), packages, showcase, 'faq', license, about, compare, aiGuide, imprint, privacy]) {
    const url = '/' + language + '/' + (route ? route + '/' : '');
    const html = await read(url.slice(1) + 'index.html');
    if (noindexRoutes.has(route)) {
      assert.match(html, /noindex/, url + ' should remain noindex');
    } else {
      assert.ok(sitemap.includes('<loc>https://3c3e.de' + url + '</loc>'), url);
    }
    assert.ok(html.includes('href="/' + language + '/' + packages + '/"'), url);
    assert.ok(html.includes('href="' + licenseUrl + '"'), url);
    assert.ok(html.includes('href="' + licenseUrl + '#request"'), url);
    assert.doesNotMatch(html, /Open Source|opensource\.org\/licenses\/MIT|not yet published on npm|Auf npm ist noch keine/);
    if (installs.has(route)) {
      assert.ok(html.includes('id="install-command">npm i -D @20dimensions/' + installs.get(route) + '@beta '), url);
      assert.match(html, /command="--copy"\s+commandfor="install-command"/);
    }
    if (route === license) {
      assert.ok(html.includes(terms.trim()), url + ' must display the packaged terms');
      assert.match(html, /data-license-request/);
      assert.match(html, /mailto:info@chris-adels\.de/);
      assert.doesNotMatch(html, /data-issue-form=|name="project"/);
    }
    if ([packages, showcase, 'faq'].includes(route)) {
      assert.match(html, /data-issue-form=/);
      assert.doesNotMatch(html, /name="contact"/);
    }
  }
}
const llms = await read('llms.txt');
assert.ok(llms.includes('https://3c3e.de/en/license/'), 'llms.txt must link /en/license/');
assert.ok(llms.includes('https://3c3e.de/de/lizenz/'), 'llms.txt must link /de/lizenz/');
const redirect = await read('index.html');
assert.match(redirect, /navigator\.languages/);
assert.match(redirect, /href="\/favicon\.svg"/);
const fallback = await read('404.html');
assert.match(fallback, /noindex/);
assert.equal(fallback, await read('en/404/index.html'), 'Root 404 must match the bundled English page');

// Keep the Pages worker and Netlify redirect out of the Workers static asset bundle.
await mkdir('.cloudflare', { recursive: true });
const target = await mkdtemp('.cloudflare/site-');
await cp(source, target, {
  recursive: true,
  filter: (file) => ![join(source, '_redirects'), join(source, '_worker.js')].includes(file),
});
console.log(target);
