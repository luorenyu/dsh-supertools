import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs, {mkdtemp, mkdir, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {apply} from '../host.js';
import {createProjectGit} from '../project-git.js';
import {createProjectSearch} from '../project-search.js';

const executable = '/usr/bin/git';
const git = (cwd, ...args) => execFileSync(executable, args, {cwd, env: {
  PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.test',
}});
async function temporary(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'deepsearch-git-')));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return dir;
}
const field = (path, status, additions = null, deletions = null) => ({path, status, additions, deletions});

test('Git endpoint reports net staged and unstaged changes only within the authorized project', async t => {
  const repo = await temporary(t), workspace = join(repo, 'project [west]');
  await mkdir(join(workspace, 'sub'), {recursive: true});
  git(repo, 'init', '-q');
  const put = (path, data) => writeFile(join(workspace, path), data);
  await Promise.all([put('sub/notes.md', 'one\nold\n'), put('deleted.txt', 'old\n'), put('.env', 'old\n'),
    put('binary.bin', Buffer.from([0, 1])), put('reverted.txt', 'same\n'),
    put('.gitignore', '*.ignored\n'), put('.gitattributes', '*.md filter=test diff=test\n'), writeFile(join(repo, 'sibling.txt'), 'old\n')]);
  git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'baseline');
  await Promise.all([put('sub/notes.md', 'one\nstaged\nextra\n'), put('reverted.txt', 'staged\n'), put('new.txt', 'new\n')]);
  git(repo, 'add', '.');
  await Promise.all([put('sub/notes.md', 'one\nworking\n'), put('binary.bin', Buffer.from([0, 2])),
    put('reverted.txt', 'same\n'), put('.env', 'secret\n'), put('sub/新 文件.md', 'hello\n'), put('skip.ignored', 'ignored\n'),
    rm(join(workspace, 'deleted.txt')), writeFile(join(repo, 'sibling.txt'), 'changed\n'), writeFile(join(repo, 'outside.txt'), 'new\n')]);
  git(repo, 'config', 'filter.test.clean', 'false');
  git(repo, 'config', 'filter.test.required', 'true');
  git(repo, 'config', 'diff.test.command', 'false');
  git(repo, 'config', 'diff.test.textconv', 'false');
  const indexPath = join(repo, '.git/index'), before = await readFile(indexPath);
  const routes = new Map();
  let dispose;
  apply({sessions: new Map([['local', {header: {cwd: workspace}}]]), connection: {fetch: {register(route) {routes.set(route.path, route);}}},
    effect(setup) {dispose = setup();}});
  t.after(dispose);
  const route = routes.get('/api/deepsearch/project-git');
  assert.deepEqual(route.methods, ['POST']);
  const request = body => new Request('http://localhost/api/deepsearch/project-git', {method: 'POST',
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const run = async body => {const response = await route.fetch(request(body)); return [response.status, await response.json()];};
  assert.deepEqual(await run({sessionId: 'local', root: workspace}), [200, {root: workspace, files: [
    field('binary.bin', 'modified'), field('deleted.txt', 'deleted', 0, 1), field('new.txt', 'added', 1, 0),
    field('sub/notes.md', 'modified', 1, 1),
    // macOS filesystem normalization of non-ASCII names is independent of Git's path encoding.
    field('sub/新 文件.md', 'untracked'),
  ]}]);
  assert.equal((await run({sessionId: 'local', root: repo}))[1].code, 'ROOT_CHANGED');
  assert.equal((await run({sessionId: 'missing', root: workspace}))[1].code, 'PROJECT_SESSION_UNAVAILABLE');
  assert.equal((await run({sessionId: 'local', root: workspace, path: '..'}))[0], 400);
  assert.deepEqual(await readFile(indexPath), before);
});

test('root changes while Git runs suppress the response', async t => {
  const original = await temporary(t), changed = await temporary(t);
  let current = original;
  const service = createProjectSearch({resolveRoot: () => current});
  t.after(() => service.dispose());
  await assert.rejects(service.withExpectedRoot({sessionId: 'local', root: original}, undefined, async root => {
    assert.equal(root, original);
    current = changed;
    return [field('old.txt', 'modified', 1, 0)];
  }), {code: 'ROOT_CHANGED'});
});

test('unborn repo reports staged and untracked files; non-repos and absent Git are harmless', async t => {
  const root = await temporary(t);
  const service = createProjectGit();
  t.after(() => service.dispose());
  assert.deepEqual(await service.snapshot(root), []);
  git(root, 'init', '-q');
  await writeFile(join(root, 'added.txt'), 'staged\n');
  git(root, 'add', 'added.txt');
  await writeFile(join(root, 'added.txt'), 'staged\nand saved\n');
  await writeFile(join(root, 'new.txt'), 'untracked\n');
  assert.deepEqual(await service.snapshot(root), [field('added.txt', 'added', 2, 0), field('new.txt', 'untracked')]);
  assert.deepEqual(await createProjectGit({gitPath: join(root, 'missing-git')}).snapshot(root), []);
  assert.deepEqual(await createProjectGit({maxOutputBytes: 12}).snapshot(root), []);
});

test('concurrent callers share the batch; timeout and individual cancellation stay isolated', async () => {
  let executions = 0;
  const service = createProjectGit({timeoutMs: 30, exec: (_path, _args, {signal}) => new Promise((_, reject) => {
    executions++;
    signal.addEventListener('abort', () => reject(signal.reason), {once: true});
  })});
  const controller = new AbortController();
  const canceled = service.snapshot('/example', controller.signal);
  const other = service.snapshot('/example');
  controller.abort();
  await assert.rejects(canceled, {name: 'AbortError'});
  assert.deepEqual(await other, []);
  assert.equal(executions, 1);
  service.dispose();
});

function host(t, sessions) {
  const routes = new Map();
  apply({sessions, connection: {fetch: {register(route) {routes.set(route.path, route);}}}, effect(setup) {t.after(setup());}});
  return async (name, body, signal) => {
    const endpoint = '/api/deepsearch/' + name;
    const response = await routes.get(endpoint).fetch(new Request('http://localhost' + endpoint, {method: 'POST',
      headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal}));
    return [response.status, await response.json()];
  };
}

test('single-file diff is authorized, revision-matched, zero-context and read-only', async t => {
  const repo = await temporary(t), root = join(repo, 'project [west]'), path = 'file [a].txt';
  await mkdir(root);
  git(repo, 'init', '-q');
  const put = (name, text) => writeFile(join(root, name), text);
  await Promise.all([put(path, 'remove me\r\nkeep 1\r\nkeep 2\r\nold\r\nkeep 3\r\nkeep 4\r\n'),
    put('clean.txt', 'clean\n'), put('binary-head.txt', Buffer.from([0, 1])), put('.gitignore', 'ignored.txt\n')]);
  git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'baseline');
  await put(path, 'staged\n'); git(repo, 'add', '.');
  await Promise.all([put(path, 'keep 1\r\nkeep 2\r\nnew\r\nkeep 3\r\nkeep 4\r\nappend'), put('added.txt', 'one\ntwo\n'),
    put('binary-head.txt', 'now text\n'), put('ignored.txt', 'ignored\n'), put('.env', 'secret\n'), put('huge-lines.txt', 'line\n'.repeat(10001))]);
  const index = join(repo, '.git/index'), before = await readFile(index);
  const call = host(t, new Map([['session', {header: {cwd: root}}]]));
  const scope = {sessionId: 'session', root};
  const editorRead = async path => {
    const [status, file] = await call('editor-read', {...scope, path});
    assert.equal(status, 200, JSON.stringify(file));
    return file.version;
  };
  const request = {...scope, path, revision: await editorRead(path)};
  assert.deepEqual(await call('project-git-diff', request), [200, {root, path, revision: request.revision, hunks: [
    {oldStart: 1, oldCount: 1, newStart: 0, newCount: 0, removed: ['remove me'], added: []},
    {oldStart: 4, oldCount: 1, newStart: 3, newCount: 1, removed: ['old'], added: ['new']},
    {oldStart: 6, oldCount: 0, newStart: 6, newCount: 1, removed: [], added: ['append']},
  ]}]);
  const diff = async path => call('project-git-diff', {...scope, path, revision: await editorRead(path)});
  assert.deepEqual((await diff('clean.txt'))[1].hunks, []);
  assert.deepEqual((await diff('added.txt'))[1].hunks, [{oldStart: 0, oldCount: 0, newStart: 1, newCount: 2, removed: [], added: ['one', 'two']}]);
  assert.equal((await diff('binary-head.txt'))[1].code, 'GIT_DIFF_UNSUPPORTED');
  assert.equal((await diff('huge-lines.txt'))[1].code, 'GIT_DIFF_LIMIT');
  for (const [override, status, code] of [[{root: repo}, 409, 'EDITOR_CONFLICT'], [{sessionId: 'missing'}, 409, 'PROJECT_SESSION_UNAVAILABLE'],
    [{path: '../file.txt'}, 400, 'INVALID_REQUEST'], [{path: '.env'}, 403, 'UNSAFE_PATH'], [{path: 'ignored.txt'}, 409, 'RESULT_EXPIRED']]) {
    const [actual, error] = await call('project-git-diff', {...request, ...override});
    assert.equal(actual, status); assert.equal(error.code, code);
  }
  await put(path, 'changed after revision\n');
  assert.equal((await call('project-git-diff', request))[1].code, 'GIT_REVISION_CHANGED');
  assert.deepEqual(await readFile(index), before);
});

test('changed-only name and content searches intersect authorization and scope before limits', async t => {
  const root = await temporary(t);
  git(root, 'init', '-q');
  await mkdir(join(root, 'scope')); await mkdir(join(root, 'outside'));
  const put = (path, text = 'needle\n') => writeFile(join(root, path), text);
  await Promise.all([put('.gitignore', 'ignored-*\n'), put('scope/needle-a.txt'), put('scope/needle-z.txt', 'old\n')]);
  git(root, 'add', '.'); git(root, 'commit', '-qm', 'baseline');
  await Promise.all([put('scope/needle-z.txt'), put('scope/ignored-needle.txt'), put('scope/needle.env.pem'), put('outside/needle.txt')]);
  const gitService = createProjectGit();
  const engine = createProjectSearch({resolveRoot: () => root, readGit: gitService.completeSnapshot,
    limits: {maxResultFiles: 1, maxMatches: 1, maxTotalBytes: 7}});
  t.after(() => {gitService.dispose(); engine.dispose();});
  const input = {sessionId: 'session', query: 'needle', directory: 'scope', include: ['*.txt']};
  for (const method of ['filenames', 'search']) {
    assert.deepEqual((await engine[method](input)).files.map(file => file.path), ['scope/needle-a.txt']);
    const filtered = await engine[method]({...input, changedOnly: true});
    assert.deepEqual(filtered.files.map(file => file.path), ['scope/needle-z.txt']);
    assert.equal(filtered.coverage.eligibleFiles, 1);
    assert.deepEqual((await engine[method]({...input, exclude: ['*z.txt'], changedOnly: true})).files, []);
    await assert.rejects(engine[method]({...input, changedOnly: 'true'}), {code: 'INVALID_REQUEST'});
  }
  const noGit = await temporary(t);
  await assert.rejects(gitService.completeSnapshot(noGit), {code: 'GIT_UNAVAILABLE'});
});

test('content byte budget follows sorted paths despite out-of-order stat completion', async t => {
  const root = await temporary(t);
  const names = ['a.txt', 'b.txt', 'c.txt', 'd.txt'];
  await Promise.all(names.map((name, index) => writeFile(join(root, name), ['hit aa\n', 'hit\n', 'hit long\n', 'hi'][index])));
  const engine = createProjectSearch({resolveRoot: () => root, readGit: () => names.slice().reverse().map(name => field(name, 'modified')),
    limits: {maxTotalBytes: 10, readConcurrency: 4}});
  t.after(() => engine.dispose());
  const open = fs.open;
  let releaseFirst, order = [], reads = [];
  let firstMayFinish = new Promise(resolve => {releaseFirst = resolve;});
  t.mock.method(fs, 'open', async (path, ...args) => {
    const handle = await open(path, ...args);
    const name = names.find(name => path === join(root, name));
    if (!name) return handle;
    const stat = handle.stat.bind(handle), read = handle.read.bind(handle);
    handle.stat = async (...args) => {
      const result = await stat(...args);
      if (name === 'a.txt') await firstMayFinish;
      order.push(name);
      if (name === 'b.txt') releaseFirst();
      return result;
    };
    handle.read = (...args) => {reads.push(name); return read(...args);};
    return handle;
  });
  syncBuiltinESMExports();
  try {
    for (const changedOnly of [false, true]) {
      order = []; reads = []; firstMayFinish = new Promise(resolve => {releaseFirst = resolve;});
      const result = await engine.search({sessionId: 'session', query: 'hit', changedOnly});
      assert.ok(order.indexOf('b.txt') < order.indexOf('a.txt'), 'stats actually finish out of order');
      assert.deepEqual(result.files.map(file => file.path), ['a.txt']);
      assert.deepEqual([...new Set(reads)], ['a.txt']);
      assert.equal(result.coverage.scannedBytes, 7);
      assert.equal(result.coverage.scannedFiles, 1);
      assert.equal(result.coverage.eligibleFiles, 4);
      assert.ok(result.coverage.reasons.includes('total-bytes'));
      assert.equal(result.truncated, true);
    }
  } finally {t.mock.restoreAll(); syncBuiltinESMExports();}
});

