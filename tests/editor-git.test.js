import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../editor-client.js', import.meta.url), 'utf8');
const window = {addEventListener(){}, removeEventListener(){}};
const exportsMarker = 'window.__DeepSearchEditor=Object.freeze';
assert.ok(source.includes(exportsMarker));
vm.runInNewContext(source.replace(exportsMarker, 'window.testGit = {editorGitRequest, loadEditorGit, editorGitPositions, stepEditorGitHunk, renderEditorGitDiff, K, editorGitMarks, setEditorGitMarks};'+exportsMarker), {window});
const {editorGitRequest, loadEditorGit, editorGitPositions, stepEditorGitHunk, renderEditorGitDiff, K, editorGitMarks, setEditorGitMarks} = window.testGit;
const json = value => JSON.parse(JSON.stringify(value));
const scope = {sessionId:'s',root:'/test',path:'src/test.js'};
const expected = {...scope,revision:'v1'};
const replacement = {oldStart:3,oldCount:1,newStart:3,newCount:1,removed:['old'],added:['<b>new</b>']};

const storeWith = extra => window.__DeepSearchEditor.createEditorStore({api:async (route, body) => {
  if (route === 'editor-read') return {...body,version:'v1',text:'old'};
  assert.equal(route, 'editor-save');
  assert.equal(body.version, 'v1');
  return {...scope,version:'v2',text:body.text};
}, ...extra});

test('diff request binds the clean editor baseline revision, including after save', async () => {
  const store = storeWith();
  const record = await store.open(scope);
  assert.deepEqual(json(editorGitRequest(record)), expected);
  store.edit(record.key, 'draft');
  assert.equal(editorGitRequest(record), null);
  assert.equal(record.editEpoch, 1);
  const save = store.save(record.key);
  assert.equal(editorGitRequest(record), null);
  assert.equal(await save, true);
  assert.deepEqual(json(editorGitRequest(record)), {...expected, revision:'v2'});
  for (const flag of ['saving','conflict','recovery']) assert.equal(editorGitRequest({...record, [flag]:true}), null);
});

test('in-flight results are discarded on abortion, selection changes, and dirty then undo', async () => {
  const store = storeWith();
  const record = await store.open(scope);
  for (const invalidate of [
    ctrl => ctrl.abort(),
    async () => {await store.open({...scope,path:'b.js'});},
    () => {store.edit(record.key, 'draft'); store.edit(record.key, 'old');},
  ]) {
    store.select(record.key);
    const epoch = record.editEpoch;
    let resolve;
    const controller = new AbortController();
    const pending = loadEditorGit((route, body, signal) => {
      assert.equal(route,'project-git-diff'); assert.equal(body,expected); assert.equal(signal,controller.signal);
      return new Promise(done => {resolve = done;});
    }, expected, controller.signal, () => store.activeFor(scope) === record && editorGitRequest(record)?.revision === 'v1' && epoch === record.editEpoch);
    await invalidate(controller);
    resolve({...expected,hunks:[replacement]});
    assert.equal(await pending, null);
  }
});

test('Git failures and mismatched responses are distinct from a valid clean file', async () => {
  const signal = new AbortController().signal, current = () => true;
  for (const bad of [{path:'other',hunks:[]}, {root:'/other',hunks:[]}, {revision:'v0',hunks:[]}, {hunks:[{...replacement, newCount:4}]}]) {
    assert.ok((await loadEditorGit(async () => ({...expected,...bad}), expected, signal, current)).error);
  }
  assert.equal((await loadEditorGit(async () => {throw new Error('Git failed');}, expected, signal, current)).error, 'Git failed');
  assert.deepEqual(json(await loadEditorGit(async () => ({...expected,hunks:[]}), expected, signal, current)), {hunks:[]});
});

test('Git markers distinguish added/modified lines and BOF, middle and EOF deletions without changing line coordinates', () => {
  const doc = K.create({doc:'a\nb\nc\nd\ne'}).doc;
  const {marks, stops} = editorGitPositions(doc, [
    {newStart:0,newCount:0,oldCount:1},
    {newStart:1,newCount:1,oldCount:0},
    {newStart:2,newCount:0,oldCount:2},
    replacement,
    {newStart:5,newCount:0,oldCount:1},
  ]);
  assert.deepEqual(json([...marks]), [[0,{before:1,kind:'added'}],[4,{before:2,kind:'modified'}],[8,{after:1}]]);
  assert.deepEqual(json(stops), [0,0,4,4,9]);
  assert.equal(doc.lines,5);
  assert.equal(editorGitPositions(doc, [{newStart:5,newCount:2,oldCount:0}]),null);
  assert.deepEqual(json(editorGitPositions(K.create({doc:'first\n'}).doc, [{newStart:1,newCount:0,oldCount:1}]).stops), [6]);
});

test('a CodeMirror edit clears Git marks in the same transaction', () => {
  const state = K.create({doc:'a',extensions:[editorGitMarks]});
  const marks = new Map([[0,{kind:'added'}]]);
  const marked = state.update({effects:setEditorGitMarks.of(marks)}).state;
  assert.equal(marked.field(editorGitMarks),marks);
  assert.equal(marked.update({selection:{anchor:1}}).state.field(editorGitMarks), marks);
  assert.equal(marked.update({changes:{from:0,insert:'draft\n'}}).state.field(editorGitMarks).size,0);
});

test('next/previous hunk wrap and traverse hunks sharing a deletion boundary', () => {
  const stops = [0,0,7,12];
  assert.equal(stepEditorGitHunk(stops,0,-1,1),0);
  assert.equal(stepEditorGitHunk(stops,0,0,1),1);
  assert.equal(stepEditorGitHunk(stops,0,1,1),2);
  assert.equal(stepEditorGitHunk(stops,7,2,-1),1);
  assert.equal(stepEditorGitHunk(stops,12,3,1),0);
  assert.equal(stepEditorGitHunk(stops,0,0,-1),3);
  assert.equal(stepEditorGitHunk(stops,10,-1,1),3);
  assert.equal(stepEditorGitHunk(stops,10,-1,-1),2);
});

test('inline diff displays literal text with old/new line numbers and exposes no write controls', () => {
  const h = (tag,props,...children) => ({tag,props,children});
  const tree = renderEditorGitDiff(h,{id:'diff',hunk:replacement,index:1,count:4});
  const nodes = function* walk(node) {
    if (node && typeof node === 'object') {yield node; for (const child of node.children) yield* walk(child);}
  };
  const flat = [...nodes(tree)];
  assert.equal(tree.props['aria-label'],'Read-only Git Diff');
  assert.ok(flat.some(node => node.children[0] === 'Hunk 2 of 4'));
  assert.deepEqual(flat.filter(node => node.tag==='code').map(node => node.children[0]),['old','<b>new</b>']);
  assert.deepEqual(flat.filter(node => node.props?.className==='ds-git-diff-number').map(node => node.children[0]),[3,3]);
  assert.ok(flat.every(node => !node.props?.contentEditable && !node.props?.dangerouslySetInnerHTML && !['textarea','input','button'].includes(node.tag)));
  assert.ok([...nodes(renderEditorGitDiff(h,{error:'Not a repository'}))].some(node => node.props?.role==='alert'));
});

test('revealOwned opens the Editor only for the matching mounted workspace', () => {
  const opens = [];
  let mounted = 's';
  const tabs = {register(){}};
  const sidebar = {mounted:{getSnapshot:()=>mounted},openTab:(...args)=>opens.push(args)};
  const ctx = {
    inject(_plugins, fn){return fn({get:name=>name==='sidebarRightTabs'?tabs:sidebar});},
    slots:{inject(_slot, fn){return fn();},register(){}},
  };
  const editor = window.__DeepSearchEditor.install({ctx,React:{createElement(){}},api(){}});
  const workspace = {sessionId:'s',root:'/test'};
  assert.equal(editor.revealOwned(workspace),false);
  editor.setScope(workspace);
  assert.equal(editor.revealOwned({...workspace,root:'/other'}),false);
  assert.equal(editor.revealOwned(workspace),true);
  assert.equal(opens.length,1);
  mounted = 'new';
  assert.equal(editor.revealOwned(workspace),false);
  editor.dispose();
  assert.equal(editor.revealOwned(workspace),false);
});
