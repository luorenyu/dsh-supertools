import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const script = readFileSync(new URL('../project-dialogs.js', import.meta.url), 'utf8');
const walk = function* (node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {for (const child of node) yield* walk(child); return;}
  if (typeof node.type === 'function' && node.type.name === 'Mark') {yield* walk(node.type(node.props));return;}
  yield node;
  yield* walk(node.children);
};
const flush = () => new Promise(resolve => setImmediate(resolve));
function fixture(t, truncated = false) {
  const root = '/fixture';
  const rows = [
    {path:'first.txt', line:4, text:'first needle', ranges:[[6,12]]},
    {path:'second.txt', line:9, text:'other needle', ranges:[[6,12]]},
  ];
  let snapshot = {sessionId:'s', root, query:'needle', index:0, files:[], searched:true, truncated};
  let listener, Overlay;
  const requests = [];
  const search = {
    getSnapshot:() => snapshot, rows:() => rows, lease() {},
    subscribe(fn) {listener = fn; return () => {};},
    select(index) {snapshot = {...snapshot,index}; listener();},
    update(patch) {snapshot = {...snapshot,...patch}; listener();},
    restore(point) {snapshot = point; listener(); return true;},
    async open() {return true;},
  };
  const window = {};
  runInNewContext(script,{window,AbortController,clearTimeout,setTimeout});
  const dialog = window.__DeepSearchProjectDialogs.install({
    ctx:{slots:{inject:(_,register) => register(), register:(_,component) => {Overlay = component; return () => {};}}},
    React:{createElement:(type,props,...children)=>({type,props,children}),useRef:()=>({current:null}),useEffect(){},useLayoutEffect(){},useState:value=>[value,()=>{}],useMemo:fn=>fn(),useSyncExternalStore:(_,get)=>get()},
    gitUI:{useSnapshot:()=>({files:new Map([['first.txt',{status:'M'}]])}),badge(value){return value?.status;},css:''}, search,
    getEditor:()=>({revealOwned:()=>true,openFile:async()=>{}}),
    api:(route,body,signal) => new Promise((resolve,reject)=>requests.push({route,body,signal,resolve,reject})),
  });
  t.after(() => dialog.dispose());
  dialog.open('content');
  const withClass = name => [...walk(Overlay())].find(node => node.props?.className === name);
  return {root,requests,search,withClass,dialog,Overlay};
}

test('a failed read shows only the active hit as a labeled snippet; returning retries the full read', async t => {
  const {requests,root,search,withClass} = fixture(t);
  assert.equal(requests[0].route,'editor-read');
  requests[0].reject(new Error('file unavailable'));
  await flush();
  assert.match(withClass('deepsearch-dialog-preview-title').children[0], /非全文/);
  const fallback = withClass('deepsearch-dialog-preview-fallback');
  assert.ok([...walk(fallback)].some(node => node.type === 'mark' && node.children[0] === 'needle'));
  assert.ok([...walk(fallback)].some(node => node.props?.role === 'status' && node.children[0].includes('file unavailable')));
  assert.equal(withClass('deepsearch-dialog-notices'), undefined);
  search.select(1);
  assert.equal(withClass('deepsearch-dialog-preview-fallback'), undefined);
  search.select(0);
  assert.equal(requests[1].signal.aborted, true);
  requests[1].reject(new Error('obsolete failure'));
  requests[2].resolve({root,path:'first.txt',text:'one\ntwo\nthree\nfirst needle'});
  await flush();
  assert.match(withClass('deepsearch-dialog-preview-title').children[0], /first.txt · 只读完整文件 · 4 行/);
  assert.equal(withClass('deepsearch-dialog-preview-fallback'), undefined);
});

test('search warnings sit in a notice container with spacing before the results', t => {
  const {withClass} = fixture(t, true);
  const dialog = withClass('deepsearch-panel deepsearch-project-dialog');
  const index = dialog.children.findIndex(node => node?.props?.className === 'deepsearch-dialog-notices');
  assert.ok(index >= 0);
  assert.equal(dialog.children[index+1]?.props?.className, 'deepsearch-dialog-workspace');
  assert.match(dialog.children.find(node => node?.type === 'style').children[0], /\.deepsearch-dialog-notices\{[^}]*margin-bottom:8px/);
  assert.equal(withClass('deepsearch-warning').props.role,'status');
});

const button = (node,text) => [...walk(node)].find(el=>el.type === 'button' && el.children.includes(text));

test('only a revision-matched Git response colors the full preview, without shifting lines or losing the match', async t=>{
  const {requests,root,withClass}=fixture(t);
  requests[0].resolve({root,path:'first.txt',text:'one\ntwo\nthree\nfirst needle',version:'r1'});
  await flush();
  assert.equal(requests[1].route,'project-git-diff');
  assert.equal(requests[1].body.revision,'r1');
  requests[1].resolve({root,path:'first.txt',revision:'r1',hunks:[{newStart:0,newCount:0,oldCount:2},{newStart:2,newCount:1,oldCount:0},{newStart:4,newCount:1,oldCount:1}]});
  await flush();
  const rendered=withClass('deepsearch-dialog-preview').children[1];
  const nodes=[...walk(rendered.type(rendered.props))];
  assert.deepEqual(nodes.filter(node=>node.props?.['data-line']).map(node=>node.props['data-git-change']),[undefined,'added',undefined,'modified']);
  assert.ok(nodes.some(node=>node.props?.title==='此行之前删除 2 行'));
  assert.ok(nodes.some(node=>node.type==='mark' && node.children.includes('needle')));
});

test('Git decorations from the old selection cannot land on a different preview',async t=>{
  const {requests,root,search,withClass}=fixture(t);
  requests[0].resolve({root,path:'first.txt',text:'first needle',version:'old'}); await flush();
  search.select(1);
  assert.equal(requests[1].signal.aborted,true);
  requests[2].resolve({root,path:'second.txt',text:'second needle',version:'new'}); await flush();
  requests[1].resolve({root,path:'first.txt',revision:'old',hunks:[{newStart:1,newCount:1,oldCount:0}]});
  requests[3].resolve({root,path:'second.txt',revision:'another version',hunks:[{newStart:1,newCount:1,oldCount:0}]}); await flush();
  assert.match(withClass('deepsearch-dialog-preview-title').children[0],/second.txt.*Git 行标记不可用/);
  assert.equal(withClass('deepsearch-dialog-preview').children[1].props.preview.hunks,undefined);
});

test('editor return restores selected search and scope, while fixed results are workspace-bound',async t=>{
  const {dialog,Overlay,search,root}=fixture(t);
  const controls=()=>dialog.Controls({sessionId:'s',root});
  const pin=()=>dialog.PinnedPanel({sessionId:'s',root});
  search.select(1);
  const second=[...walk(Overlay())].find(node=>node.props?.['data-result-index']===1);
  second.props.onDoubleClick(); await flush();
  assert.equal(Overlay(),null);
  search.update({query:'other',index:0});
  button(controls(),'返回搜索结果').props.onClick();
  assert.equal(search.getSnapshot().query,'needle');
  assert.equal(search.getSnapshot().index,1);
  await button(Overlay(),'固定到右侧').props.onClick();
  assert.equal(Overlay(),null);
  assert.ok(pin());
  search.update({query:'newer'});
  assert.ok([...walk(pin())].some(el=>el.type==='strong' && el.children[0].startsWith('needle')));
  search.update({sessionId:'another',root:'/different'});
  assert.equal(pin(),null);
});

test('Double Shift filename results show Git badges, scope spacing and submit the changed-only filter',async t=>{
  const {dialog,Overlay,requests,root,withClass}=fixture(t);
  dialog.open('files');
  assert.equal(withClass('deepsearch-dialog-scope').props.style.paddingTop,8);
  button(Overlay(),'仅变更文件').props.onClick();
  await new Promise(resolve=>setTimeout(resolve,230));
  const names=requests.find(value=>value.route==='project-filenames');
  assert.ok(names);
  assert.equal(names.body.changedOnly,true);
  names.resolve({root,files:[{path:'first.txt'}]}); await flush();
  const row=[...walk(Overlay())].find(node=>node.props?.['data-result-index']===0);
  assert.ok([...walk(row)].some(node=>node.children.includes('M')));
});
