import http from 'node:http';
import {readFile, writeFile, mkdtemp, rm, copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {catalog, search} from '../../scripts/demo/fixtures.mjs';
// No installs: provide existing React UMD files and an existing Playwright package.
const [react,reactDOM,playwright,chrome]=process.argv.slice(2);
if(!react||!reactDOM||!playwright||!chrome) throw Error('Usage: node desktop/demo/capture-settings.mjs REACT_UMD REACT_DOM_UMD PLAYWRIGHT_PACKAGE CHROME_EXECUTABLE');
const {chromium}=createRequire(import.meta.url)(resolve(playwright));
const desktop=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const manifest=JSON.parse(await readFile(resolve(desktop,'package.json'),'utf8'));
const root='/demo/orbit-notes', sessionId='demo-s1';
const files={
'src/cache-store.js':[
'// Local cache for the fictional Orbit Notes project.',
'const MAX_ENTRIES = 40;',
'const DEFAULT_TTL = 60_000;',
'',
'export function createCache(options = {}) {',
'  const entries = new Map();',
'  const ttl = options.ttl ?? DEFAULT_TTL;',
'',
'  function get(key) {',
'    const item = entries.get(key);',
'    if (!item || item.expires < Date.now()) return null;',
'    return item.value;',
'  }',
'',
'  function set(key, value) {',
'    if (entries.size >= MAX_ENTRIES) {',
'      entries.delete(entries.keys().next().value);',
'    }',
'    entries.set(key, { value, expires: Date.now() + ttl });',
'  }',
'',
'  return { get, set, clear: () => entries.clear() };',
'}',''].join('\n'),
'src/cache-panel.js':"import { createCache } from './cache-store.js';\nexport const cache = createCache();\n",
 'tests/cache-store.test.js':"import { createCache } from '../src/cache-store.js';\nconst cache = createCache();\ncache.set('note', 'demo');\n",
 'README.md':'# Orbit Notes\nFictional example project.\n',
 'src/index.js':"export { createCache } from './cache-store.js';\n"
};
const gitFiles=[{path:'src/cache-store.js',status:'modified',additions:2,deletions:2},{path:'src/cache-panel.js',status:'added',additions:2,deletions:0}];
const hunks=[{oldStart:2,oldCount:1,newStart:2,newCount:1,removed:['const MAX_ENTRIES = 20;'],added:['const MAX_ENTRIES = 40;']},{oldStart:3,oldCount:1,newStart:3,newCount:1,removed:['const DEFAULT_TTL = 30_000;'],added:['const DEFAULT_TTL = 60_000;']}];
const host=`
const h=React.createElement, roots=new Map(), commands=new Map(), slots=new Map(), no=()=>()=>{};
const store=value=>({getSnapshot:()=>value,subscribe:no});
const sessionId='demo-s1', root='/demo/orbit-notes';
const current=store({key:sessionId}), sessions=store({byId:{[sessionId]:{id:sessionId,cwd:root,retainedBy:{mainView:1}}}});
const sidebar={mounted:store(sessionId),openTab(){const Component=slots.get('sidebar.right.pane.tab');const seat=document.getElementById('editor');seat.hidden=false;roots.get('editor').render(h(Component,{sessionId}));},isExpanded:()=>true,active:()=>null};
const ctx={effect(fn){fn();},inject(names,fn){return fn({get:name=>name==='sidebarRightTabs'?{register:no}:sidebar});},
 slots:{inject(name,fn){if(['shell.overlay','settings.section','sidebar.right.pane.tab'].includes(name)) return fn();return ()=>{};},register(slot,Component){slots.set(slot.name,Component);if(slot.name==='shell.overlay'){const seat=document.createElement('div');document.getElementById('overlays').appendChild(seat);const r=ReactDOM.createRoot(seat);roots.set(slot.id,r);r.render(h(Component));return ()=>r.unmount();}return ()=>{};}},
 sessions:{list:sessions},uiSession:{adapter:{current}},contextMenus:{register:no}, uiWorkspace:{openSession(){throw Error('Native session navigation not supported in demo');}},
 shortcuts:{register(command){commands.set(command.id,command);return ()=>commands.delete(command.id);}},layout:{selectPanel(){throw Error('Native layout unavailable');}}
};
roots.set('editor',ReactDOM.createRoot(document.getElementById('editor')));
window.__ModuleLoader__={load({factory}){factory(name=>{if(name==='react')return React;if(name==='@deepseek-ai/dsh-client-ui-primitives')return {};throw Error('Unknown module '+name);}).apply(ctx);window.demoReady=true;}};
// Adapter invokes the real registered host shortcut on the matching keyboard event.
window.addEventListener('keydown',event=>{if(event.code==='KeyF'&&event.shiftKey&&(event.metaKey||event.ctrlKey)){event.preventDefault();commands.get('deepsearch.project-content')?.resolve()?.run();}});
`;
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Super Tools · isolated demo</title><style>
:root{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#263342;background:#e8eef4;color-scheme:light;--dsw-specific-input-major:#f6fbff;--dsw-alias-bg-base:#f8fafc;--dsw-alias-border-l1:#ced5df;--dsw-alias-label-primary:#1c2c3f;--dsw-alias-label-secondary:#5b6d80;--dsw-alias-bg-layer-2:#e6eff5;--dsw-alias-brand-primary:#326ea9}
*{box-sizing:border-box}body{margin:0;background:#e8eef4}body>header,body>footer{position:fixed;left:24px;right:24px;color:#53667d;font-size:13px}body>header{top:18px;display:flex;justify-content:space-between}body>footer{bottom:12px;text-align:center}#editor{position:fixed;top:48px;bottom:36px;left:24px;right:24px;border:1px solid #cbd5e1;background:white;}#editor>section{height:100%}
</style><body><header><strong>Super Tools · 真实插件组件</strong><span>隔离浏览器 / demo</span></header><div id="editor" hidden></div><div id="overlays"></div><footer>演示数据 · 虚构项目与会话 · 模拟宿主/API，非原生宿主截图</footer><script src="/react.js"></script><script src="/react-dom.js"></script><script src="/host.js"></script><script src="/client.js"></script></body></html>`;
const modules=['client.js','project-dialogs.js','project-gesture.js','editor-client.js','settings-panel.js','sidebar-beam.js','sidebar-locate.js'];
const asset=new Map(await Promise.all(modules.map(async name=>[name,await readFile(resolve(desktop,name))])));
const requests=[]; const unknown=[];
const coverage={complete:true};
const server=http.createServer(async(req,res)=>{try{
 res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'");
 const url=new URL(req.url,'http://127.0.0.1'), route=url.pathname.replace('/api/deepsearch/','').replace(/^\//,'');
 if(req.method==='GET'){
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end(html)}
  if(route==='favicon.ico'){res.writeHead(204);return res.end()}
  if(route==='host.js'||route==='react.js'||route==='react-dom.js'||asset.has(route)){res.setHeader('Content-Type','text/javascript;charset=utf-8');return res.end(route==='host.js'?host:route==='react.js'?await readFile(react):route==='react-dom.js'?await readFile(reactDOM):asset.get(route));}
  if(route==='catalog'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(catalog()));}
 }
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>8192)throw Error('request too large')};const body=raw?JSON.parse(raw):{};
 requests.push({route,body});let result;
 const names=Object.keys(files);
 switch(route){
  case 'search':result=search(body);break;
  case 'project-info':result={root};break;
  case 'project-git':result={root,files:gitFiles};break;
  case 'project-filenames':result={root,files:names.filter(p=>p.includes(body.query||'')).map(path=>({path})),coverage};break;
  case 'project-search-start':{const q=body.query;const matches=names.flatMap(path=>{const m=files[path].split('\n').flatMap((text,i)=>{const a=text.indexOf(q);return a<0?[]:[{line:i+1,text,ranges:[[a,a+q.length]]}]});return m.length?[{path,matches:m}]:[]});result={jobId:'demo-job',done:true,result:{root,files:matches,matchCount:matches.reduce((n,f)=>n+f.matches.length,0),coverage}};break;}
  case 'project-search-cancel':result={};break;
  case 'editor-read':assert.ok(Object.hasOwn(files,body.path));result={root,path:body.path,text:files[body.path],version:'demo-v1',encoding:'UTF-8',eol:'LF'};break;
  case 'project-git-diff':result={root,path:body.path,revision:body.revision,hunks:body.path==='src/cache-store.js'?hunks:[]};break;
  case 'project-file-resolve':case 'project-resolve':assert.ok(Object.hasOwn(files,body.path));result={root,path:root+'/'+body.path,line:body.line||1};break;
  case 'editor-directory':{const directory=body.directory||'',prefix=directory?directory+'/':'',entries=new Map();for(const p of names.filter(p=>p.startsWith(prefix))){const tail=p.slice(prefix.length),name=tail.split('/')[0];entries.set(name,{name,path:prefix+name,kind:tail.includes('/')?'directory':'file'});}result={root,directory,entries:[...entries.values()],complete:true,nextCursor:null};break;}
  default:unknown.push(route);res.writeHead(404);return res.end('Not allowed in isolated fixture');
 }
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
}catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
let browser;const temp=await mkdtemp(resolve(tmpdir(),'supertools-capture-'));
const records=[];const errors=[];
try{
 browser=await chromium.launch({headless:true,executablePath:resolve(chrome),args:['--no-first-run','--disable-background-networking','--disable-sync','--no-default-browser-check']});
 const context=await browser.newContext({viewport:{width:1200,height:800},deviceScaleFactor:1,timezoneId:'Asia/Shanghai',colorScheme:'light'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await page.goto(url);await page.waitForFunction(()=>window.demoReady&&window.__DeepSearchProjectGesture);await page.waitForTimeout(200);
 async function shot(name,locator){await locator.waitFor({state:'visible'});await page.waitForTimeout(200);const text=await locator.innerText();await page.screenshot({path:resolve(temp,name+'.png'),animations:'disabled'});records.push({name,text:text.slice(0,1800)});console.log('Captured',name,text.slice(0,240));}
 await page.keyboard.press('Control+Shift+k');await page.getByLabel('搜索会话正文').fill('验收记录');await page.getByLabel('含归档').uncheck();
 await page.waitForFunction(()=>document.querySelectorAll('.deepsearch-result mark').length===4&&document.querySelector('.deepsearch-footer')?.textContent.includes('搜索完成'));
 assert.match(await page.locator('.deepsearch-footer').innerText(),new RegExp(manifest.version.replaceAll('.','\\.')));
 await shot('conversation',page.getByRole('dialog',{name:'DSH SuperTools 全文搜索'}));await page.keyboard.press('Escape');
 await page.keyboard.press('Shift');await page.keyboard.press('Shift');
 const fileInput=page.getByLabel('搜索项目文件名');await fileInput.fill('cache');
 await page.waitForFunction(()=>document.querySelectorAll('[data-result-index]').length===3&&document.querySelector('.deepsearch-dialog-file-scroll'));
 await page.waitForFunction(()=>document.querySelector('.deepsearch-dialog-file-scroll')?.textContent.includes('MAX_ENTRIES')&&document.querySelector('.ds-git-badge'));
 const splitter=page.getByRole('separator',{name:'调整结果与预览大小'});await splitter.press('Shift+ArrowUp');await splitter.press('Shift+ArrowUp');await fileInput.focus();
 await shot('project-files',page.getByRole('dialog',{name:'DSH SuperTools 项目文件搜索'}));
 await page.getByRole('tab',{name:'文本',exact:true}).click();await page.getByLabel('搜索项目内容').fill('createCache');
 await page.waitForFunction(()=>document.querySelectorAll('[data-result-index]').length>=4&&document.querySelector('.deepsearch-dialog-file-scroll')?.textContent.includes('createCache')&&document.querySelector('.deepsearch-dialog-file-scroll mark'));
 await splitter.press('Shift+ArrowUp');await page.getByLabel('搜索项目内容').focus();
 await shot('project-content',page.getByRole('dialog',{name:'DSH SuperTools 项目内容搜索'}));
 await page.locator('[data-result-index="0"]').dblclick();
 const editor=page.getByRole('region',{name:'DSH SuperTools code editor'});await editor.waitFor();await page.locator('.cm-editor').waitFor();await page.getByRole('button',{name:'Next Git hunk'}).waitFor();await page.waitForFunction(()=>!document.querySelector('[aria-label="Next Git hunk"]').disabled);
 await page.getByRole('button',{name:'Diff',exact:true}).click();await page.getByRole('region',{name:'Read-only Git Diff'}).waitFor();await page.waitForFunction(()=>document.querySelector('.ds-git-diff')?.textContent.includes('MAX_ENTRIES'));
 await shot('git-editor',editor);assert.deepEqual(errors,[]);assert.deepEqual(unknown,[]);
 for(const record of records)await copyFile(resolve(temp,record.name+'.png'),resolve(desktop,'settings-examples',record.name+'.png'));
 await writeFile(resolve(desktop,'demo','settings-capture-evidence.json'),JSON.stringify({version:manifest.version,viewport:{width:1200,height:800},sourceHashes:Object.fromEntries([...asset].map(([name,bytes])=>[name,createHash('sha256').update(bytes).digest('hex')])),records,requests,errors,unknown},null,2)+'\n');
}finally{await browser?.close();await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true});}
