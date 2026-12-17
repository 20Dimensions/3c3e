import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { 'out-dir': { type: 'string' } } });
const license = await readFile('LICENSE', 'utf8');
assert.match(license, /^3c3e Public Beta License 1\.0/);
assert.equal(await readFile('apps/starter/LICENSE', 'utf8'), license);
for (const root of ['.', 'apps/website', 'apps/starter']) {
  assert.equal(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).private, true);
}

// Test the archives in a separate project so workspace links cannot mask missing files.
const dir = await mkdtemp(join(tmpdir(), '3c3e-consumer-'));
const npm = (args, cwd = process.cwd()) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, encoding: 'utf8' });
const read = (file) => readFile(join(dir, file), 'utf8');

try {
  const packages = ['core', 'image', 'podcast'];
  const archives = JSON.parse(npm([
    'pack', '--json', '--ignore-scripts', '--pack-destination', dir,
    ...packages.map((name) => '--workspace=packages/' + name),
  ]));
  assert.equal(archives.length, packages.length);
  for (const archive of archives) {
    assert.match(archive.version, /^\d+\.\d+\.\d+-beta\.\d+$/);
    const files = archive.files.map((file) => file.path);
    for (const expected of ['package.json', 'README.md', 'LICENSE', 'dist/index.js', 'dist/index.d.ts']) {
      assert.ok(files.includes(expected), archive.name + ' is missing ' + expected);
    }
    assert.ok(files.every((file) => /^(dist\/.+\.js|dist\/.+\.d\.ts|package\.json|README\.md|AGENTS\.md|LICENSE)$/.test(file)));
  }

  await cp('apps/starter/src', join(dir, 'src'), { recursive: true });
  await cp('apps/starter/vite.config.js', join(dir, 'vite.config.js'));
  await mkdir(join(dir, 'src/icons'), { recursive: true });
  await cp('apps/website/src/icons/check.svg', join(dir, 'src/icons/check.svg'));
  await mkdir(join(dir, 'audio'));
  await writeFile(join(dir, 'package.json'), JSON.stringify({
    private: true, type: 'module',
    scripts: { build: 'vite build', probe: '3c3e-podcast probe audio' },
  }));
  const { devDependencies } = JSON.parse(await readFile('package.json', 'utf8'));
  npm([
    'install', '--no-fund', '--no-audit', '--ignore-scripts', '--strict-peer-deps',
    ...archives.map(({ filename }) => './' + filename),
    'vite@' + devDependencies.vite, 'liquidjs@' + devDependencies.liquidjs,
  ], dir);
  for (const { name, version } of archives) {
    const root = join('node_modules', name);
    const pkg = JSON.parse(await read(join(root, 'package.json')));
    assert.equal(pkg.version, version);
    assert.ok(!pkg.private);
    assert.equal(pkg.license, 'SEE LICENSE IN LICENSE');
    assert.equal(await read(join(root, 'LICENSE')), license, name + ' has a different licence');
    assert.deepEqual(pkg.publishConfig, {
      access: 'public', tag: 'beta', registry: 'https://registry.npmjs.org/',
    });
    assert.ok((await read(join(root, 'README.md'))).includes(name + '@beta'));
  }
  // Workspace overrides do not carry over to consumers of the published archives.
  const { packages: installed } = JSON.parse(await read('package-lock.json'));
  for (const [path, pkg] of Object.entries(installed)) {
    if (path.endsWith('/css-what')) {
      const [major, minor] = pkg.version.split('.').map(Number);
      assert.ok(major > 8 || (major === 8 && minor >= 1), 'Unexpected css-what@' + pkg.version + ' in ' + path);
    }
  }
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { build } from '@20dimensions/3c3e';
    import { liquidImagePlugin } from '@20dimensions/3c3e-image';
    import { liquidPodcastPlugin } from '@20dimensions/3c3e-podcast';
    if (typeof build !== 'function' || typeof liquidPodcastPlugin !== 'function'
      || liquidImagePlugin().name !== 'liquid-image') throw new Error('Unexpected package exports');
  `], { cwd: dir });
  assert.equal(npm(['run', '--silent', 'probe'], dir).trim(), '[]', 'Podcast CLI did not run');
  npm(['run', 'build'], dir);
  assert.match(await read('dist/de/index.html'), /href="\/de\/ueber-uns\/"/);
  assert.match(await read('dist/en/index.html'), /href="\/en\/about\/"/);
  assert.match(await read('dist/__spritemap.svg'), /id="sprite-check"/);
  console.log('Installed all three archives, verified the podcast CLI and built the bilingual starter.');
  if (values['out-dir']) {
    await mkdir(values['out-dir'], { recursive: true });
    for (const { filename } of archives) {
      await cp(join(dir, filename), join(values['out-dir'], filename), { errorOnExist: true, force: false });
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
