import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../client.js', import.meta.url),'utf8');
const React = {createElement:(tag,props,...children)=>({tag,props,children}),useSyncExternalStore:(_,get)=>get(),useEffect(){},Fragment:'fragment'};
const window = {__ModuleLoader__:{load({factory}){factory(id=>id==='react'?React:{});}}};
const marker = '    function createProjectSearch(ctx, request, getEditor) {';
assert.ok(source.includes(marker));
vm.runInNewContext(source.replace(marker, '    window.testGit = createProjectGitUI; return;\n'+marker), {AbortController,window});
const flush = () => new Promise(resolve=>setImmediate(resolve));

test('one scoped snapshot exposes file badges and every changed ancestor', async () => {
  const scope = {sessionId:'s', root:'/test'};
  const ui = window.testGit(React,async (route,body)=>{
    assert.equal(route,'project-git'); assert.equal(body,scope);
    return {root:scope.root,files:[{path:'src/nested/A.kt',status:'modified',additions:33,deletions:4},{path:'new.kt',status:'untracked',additions:null,deletions:null},{path:'../elsewhere',status:'modified'}]};
  });
  ui.setScope(scope); ui.refresh(); await flush();
  const git = ui.useSnapshot('s','/test');
  assert.deepEqual([...git.directories],['src/nested','src']);
  assert.deepEqual([...git.files.keys()],['src/nested/A.kt','new.kt']);
  const badge = ui.badge(git.files.get('src/nested/A.kt'));
  assert.equal(badge.props.title,'已修改 · 新增 33 行，删除 4 行');
  assert.equal(badge.children[1].children[1].children[0],'+33');
  assert.equal(ui.badge(git.files.get('new.kt')).props.title,'未跟踪');
  assert.equal(ui.useSnapshot('other','/test').files.size,0);
});

test('ignores an old request even if it resolves after a scope switch', async () => {
  const requests = [];
  const ui = window.testGit(React,(_,body,signal)=>new Promise(resolve=>requests.push({body,signal,resolve})));
  ui.setScope({sessionId:'a',root:'/a'});ui.refresh();await flush();
  ui.setScope({sessionId:'b',root:'/b'});ui.refresh();await flush();
  assert.ok(requests[0].signal.aborted);
  requests[1].resolve({root:'/b',files:[{path:'b',status:'added'}]});
  requests[0].resolve({root:'/a',files:[{path:'a',status:'added'}]});
  await flush();
  assert.deepEqual([...ui.useSnapshot('b','/b').files.keys()],['b']);
});
