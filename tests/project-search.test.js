import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createProjectSearch} from '../project-search.js';

async function fixture(t, limits, spawnOverride) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'deepsearch-eligibility-')));
  const search = createProjectSearch({resolveRoot: () => root, limits, spawn: spawnOverride});
  t.after(async () => {search.dispose(); await fs.rm(root, {recursive: true, force: true});});
  const put = async (name, text = 'one\ntwo\n') => {
    const absolute = path.join(root, name);
    await fs.mkdir(path.dirname(absolute), {recursive: true});
    await fs.writeFile(absolute, text);
  };
  const input = name => ({sessionId: 'preview', root, path: name});
  return {root, search, put, input};
}

test('single-file eligibility keeps ripgrep root and nested ignore rules fresh', async t => {
  const {root, search, put, input} = await fixture(t);
  await put('.gitignore', '/excluded/\n*.generated\n');
  await put('src/.ignore', '!keep.generated\nlocal.txt\n');
  await put('src/.rgignore', 'ripgrep.txt\n');
  for (const name of ['src/keep.generated', 'src/skip.generated', 'src/local.txt', 'src/ripgrep.txt', 'excluded/file.txt', '.hidden.txt']) await put(name);
  assert.deepEqual(await search.context({...input('src/keep.generated'), line: 2}), {root, path: 'src/keep.generated', fromLine: 1, lines: ['one', 'two'], line: 2});
  assert.equal((await search.fileResolve(input('.hidden.txt'))).path, path.join(root, '.hidden.txt'));
  for (const name of ['src/skip.generated', 'src/local.txt', 'src/ripgrep.txt', 'excluded/file.txt', 'src/missing.txt', 'src']) {
    await assert.rejects(search.fileResolve(input(name)), {code: 'RESULT_EXPIRED'});
  }
  await put('src/.ignore', 'keep.generated\n');
  await assert.rejects(search.authorizeFile(input('src/keep.generated')), {code: 'RESULT_EXPIRED'});
});

test('single-file eligibility preserves Git info and global excludes', async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'deepsearch-git-home-'));
  t.after(() => fs.rm(home, {recursive: true, force: true}));
  const gitEnv = {HOME: home, XDG_CONFIG_HOME: home, GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'), GIT_CONFIG_NOSYSTEM: '1'};
  const {root, search, put, input} = await fixture(t, undefined, (exe, args, options) =>
    spawn(exe, args, {...options, env: {...options.env, ...gitEnv}}));
  const git = (...args) => {
    const result = spawnSync('git', args, {cwd: root, env: {...process.env, ...gitEnv}, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr || result.error?.message);
  };
  git('init', '-q');
  const globalIgnore = path.join(home, 'global-ignore');
  await fs.writeFile(globalIgnore, 'global.txt\n');
  git('config', '--global', 'core.excludesFile', globalIgnore);
  await put('.git/info/exclude', 'local.txt\n');
  await put('src/local.txt');
  await put('src/global.txt');
  await put('src/allowed.txt');
  await assert.rejects(search.fileResolve(input('src/local.txt')), {code: 'RESULT_EXPIRED'});
  await assert.rejects(search.fileResolve(input('src/global.txt')), {code: 'RESULT_EXPIRED'});
  assert.equal((await search.fileResolve(input('src/allowed.txt'))).path, path.join(root, 'src/allowed.txt'));
});

test('single-file eligibility treats metacharacters and UTF-8 names literally', async t => {
  const {root, search, put, input} = await fixture(t, {maxDiscoveryBytes: 80});
  const dir = process.platform === 'win32' ? '![-]{a,b} ñ' : '![]{}-?,* x ';
  const name = dir + '/-😀中 e\u0301[!],.txt';
  const unrelated = dir + '/-😁中 e\u0301[!],.txt';
  await put(name);
  await put(unrelated);
  if (process.platform !== 'win32') {
    const colon = dir + '/prefix:literal.txt ';
    await put(colon);
    assert.equal((await search.fileResolve(input(colon))).path, path.join(root, colon));
  }
  const context = await search.context({...input(name), line: 1});
  assert.equal(context.path, name);
  assert.equal((await search.fileResolve(input(unrelated))).path, path.join(root, unrelated));
  await assert.rejects(search.fileResolve(input(dir + '/-😀中 x\u0301[!],.txt')), {code: 'RESULT_EXPIRED'});
});

test('single-file eligibility stays within the byte cap in a large unignored workspace', async t => {
  const {root, search, put, input} = await fixture(t, {maxDiscoveryBytes: 64});
  const selected = 'src/nested/target.txt';
  await put(selected);
  // Higher-priority project unignores admit unrelated branches and files;
  // these must not consume the preview's listing budget.
  await put('.ignore', '!/unrelated/\n!/unrelated/**\n');
  await put('src/nested/.rgignore', '!neighbor-*\n');
  for (let i = 0; i < 20; i++) {
    await Promise.all(Array.from({length: 100}, (_, j) => put((i % 2 ? 'src/nested' : 'unrelated/' + i) + '/neighbor-' + i + '-' + j + '.txt')));
  }
  const broad = await search.filenames({sessionId: 'preview', query: 'target.txt'});
  assert.equal(broad.coverage.complete, false);
  assert.ok(broad.coverage.reasons.includes('discovery-bytes'));
  assert.equal((await search.fileResolve(input(selected))).path, path.join(root, selected));
});

test('single-file eligibility preserves root, protected, symlink and text-size checks', async t => {
  const {root, search, put, input} = await fixture(t, {maxFileBytes: 8});
  await put('allowed.txt');
  await put('secrets/notes.txt');
  await put('big.txt', '123456789');
  await put('binary.txt', '\0');
  await assert.rejects(search.fileResolve({...input('allowed.txt'), root: path.dirname(root)}), {code: 'ROOT_CHANGED'});
  await assert.rejects(search.fileResolve(input('secrets/notes.txt')), {code: 'UNSAFE_PATH'});
  await assert.rejects(search.fileResolve(input('big.txt')), {code: 'FILE_TOO_LARGE'});
  await assert.rejects(search.fileResolve(input('binary.txt')), {code: 'NOT_TEXT'});
  if (process.platform !== 'win32') {
    await fs.symlink('allowed.txt', path.join(root, 'link.txt'));
    await assert.rejects(search.fileResolve(input('link.txt')), {code: 'RESULT_EXPIRED'});
  }
});
