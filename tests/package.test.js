import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('package.json', root)));
const name = '@renyuluo/dsh-supertools';
const repository = 'https://github.com/luorenyu/dsh-supertools';

test('release identity, public registry, repository and bounded DSH compatibility agree', () => {
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, '0.3.0');
  assert.equal(manifest.type, 'module');
  assert.deepEqual(manifest.publishConfig, {access: 'public', registry: 'https://registry.npmjs.org/'});
  assert.equal(manifest.homepage, repository);
  assert.equal(manifest.repository.url, 'git+' + repository + '.git');
  assert.equal(manifest.bugs.url, repository + '/issues');
  assert.equal(manifest.engines.node, '>=22');
  assert.equal(manifest.engines.dsh, '>=0.2.2-rc.3 <0.2.3');
});

test('portable release exports manifest, locales, icon and backend without user paths', async () => {
  assert.equal(manifest.exports['.'], './runtime-' + manifest.version + '.js');
  assert.equal(manifest.exports['./package.json'], './package.json');
  assert.equal(manifest.exports['./client'], './client.js');
  assert.equal(manifest.exports['./icon'], manifest.icon);
  for (const [key, file] of Object.entries(manifest.exports)) {
    assert.ok(file.startsWith('./'), key);
    assert.ok(existsSync(new URL(file, root)), key);
    assert.equal(import.meta.resolve(name + (key === '.' ? '' : key.slice(1))), new URL(file, root).href);
  }
  for (const language of ['en', 'zh-CN']) {
    const key = './locale/' + language + '.json';
    assert.equal(manifest.exports[key], key);
    const locale = (await import(name + key.slice(1), {with: {type: 'json'}})).default;
    assert.match(locale.meta.title, /^DSH SuperTools/);
    assert.ok(locale.meta.description);
  }
  assert.deepEqual((await import(name + '/package.json', {with: {type: 'json'}})).default, manifest);
  const entry = await import(name);
  assert.equal(typeof entry.apply, 'function');
  assert.ok(entry.inject.includes('connection'));
});

test('portable DSH bundle preserves overlay id and declares web client injection', () => {
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  const overlay = readFileSync(new URL(manifest.dsh.bundle.patch, root), 'utf8');
  assert.match(overlay, /id: deepsearch-public\b/);
  assert.equal(overlay.match(/name: '([^']+)'/)[1], name);
  assert.doesNotMatch(overlay, /file:|\/Users\/|\/home\//);
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.dsh.client.immediately, true);
  for (const dependency of ['conversation', 'session', 'context-menu'])
    assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-' + dependency));
});

test('npm pack includes the current runtime and all shipped client/host modules only', () => {
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: fileURLToPath(root), encoding: 'utf8', timeout: 30_000,
  }));
  assert.equal(pack.id, name + '@' + manifest.version);
  const expected = [
    'package.json', 'runtime-0.3.0.js', 'host.js', 'search-core.js', 'client.js',
    'project-search.js', 'project-files.js', 'project-jobs.js', 'project-git.js',
    'editor-client.js', 'project-dialogs.js', 'project-gesture.js', 'sidebar-locate.js', 'settings-panel.js', 'sidebar-beam.js',
    'cordis.patch.yml', 'locale/en.json', 'locale/zh-CN.json', 'icon.svg',
    ...['conversation', 'project-files', 'project-content', 'sidebar-unread', 'sidebar-locate', 'git-editor', 'settings'].map(name => 'settings-examples/' + name + '.png'),
    'settings-examples/sidebar-locate.gif', 'settings-examples/beam.gif', 'demo/motion-capture-evidence.json', 'demo/settings-capture-evidence.json',
    'LICENSE', 'THIRD_PARTY_NOTICES.md', 'README.md', 'README.en.md', 'USAGE.md', 'SAFETY.md', 'CHANGELOG.md',
  ];
  assert.deepEqual(pack.files.map(file => file.path).sort(), expected.sort());
});
