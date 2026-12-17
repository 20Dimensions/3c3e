import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const source = 'apps/website/dist';
const read = (file) => readFile(join(source, file), 'utf8');
const sitemap = await read('sitemap.xml');
for (const [language, packages, showcase, docs] of [
  ['de', 'pakete', 'referenzen', 'dokumentation'],
  ['en', 'packages', 'showcase', 'docs'],
]) {
  for (const route of ['', docs, packages, packages + '/image', packages + '/podcast', showcase, 'faq']) {
    const url = '/' + language + '/' + (route ? route + '/' : '');
    const html = await read(url.slice(1) + 'index.html');
    assert.ok(sitemap.includes('<loc>https://3c3e.de' + url + '</loc>'), url);
    assert.ok(html.includes('href="/' + language + '/' + packages + '/"'), url);
    assert.doesNotMatch(html, /npm install @20dimensions|Open Source|opensource\.org\/licenses\/MIT/);
    if ([packages, showcase, 'faq'].includes(route)) {
      assert.match(html, /data-issue-form=/);
      assert.doesNotMatch(html, /name="contact"/);
    }
  }
}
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
