import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../sidebar-beam.js', import.meta.url), 'utf8');
function apiFixture(raw) {
  const values = new Map(raw === undefined ? [] : [['dsh-deepsearch.sidebar-beam.v1', raw]]);
  const window = {localStorage: {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)}};
  vm.runInNewContext(source, {window});
  return {api: window.__DeepSearchSidebarBeam, values, window};
}

test('preference store normalizes malformed values, persists patches, and shares stable snapshots', () => {
  const {api, values} = apiFixture(JSON.stringify({enabled: 1, style: 'nope', speed: 99, intensity: -1, runningColor: 'red'}));
  const store = api.createPreferenceStore({getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)});
  assert.equal(JSON.stringify(store.getSnapshot()), JSON.stringify({...api.defaults, speed: 12, intensity: 0}));
  let changes = 0;
  const off = store.subscribe(() => changes++);
  const before = store.getSnapshot();
  store.set({enabled: true, style: 'pulse', speed: 0.1, intensity: 2, runningColor: '#ABCDEF'});
  assert.equal(changes, 1);
  assert.notEqual(store.getSnapshot(), before);
  assert.equal(JSON.stringify(store.getSnapshot()), JSON.stringify({...api.defaults, enabled: true, style: 'pulse', speed: 2, intensity: 1, runningColor: '#abcdef'}));
  store.set({speed: 0.25});
  assert.equal(changes, 1);
  assert.equal(JSON.stringify(JSON.parse(values.get('dsh-deepsearch.sidebar-beam.v1'))), JSON.stringify(store.getSnapshot()));
  off();
  for (const value of [null, '', ' ', undefined, false, {}, NaN, Infinity]) assert.equal(api.normalizeSpeed(value),2.5);
  assert.equal(api.normalizeSpeed(2.24),2);assert.equal(api.normalizeSpeed(2.25),2.5);assert.equal(api.normalizeSpeed('11.8'),12);
});

test('statusOf uses only verified rc.5 running and approval fields', () => {
  const {api} = apiFixture();
  assert.equal(api.statusOf({running: true}), 'running');
  assert.equal(api.statusOf({running: false, pendingInteraction: {kind: 'approval'}}), 'approval');
  assert.equal(api.statusOf({running: false, pendingInteraction: {kind: 'question'}}), null);
  assert.equal(api.statusOf({phase: 'running'}), null);
  assert.equal(api.statusOf({completionUnread: true}), null);
  assert.equal(api.statusOf({retainedBy: {mainView: 1}}), null);
  assert.equal(api.statusOf({error: true}), null);
});

test('aggregateStatuses follows native catalog and subagent summary relations, preserving explicit false', () => {
  const {api}=apiFixture();
  const states=new Map([['parent',{running:false}],['child',{running:false}],['grandchild',{running:true}],['fork',{running:true}],['external',{running:true}],['unrelated',{running:true}],['unknown',{completionUnread:true}]]);
  const list={byId:{parent:{running:true}, child:{origin:'subagent',parentId:'parent',running:true},grandchild:{origin:'subagent',parentId:'child'},fork:{origin:'fork',parentId:'other'},unknown:{origin:'subagent',parentId:'other',retainedBy:{mainView:1}}},projectionsBySession:{parent:{values:{subagentCatalog:[{id:'child',mode:'continuable'}]}},other:{values:{subagentCatalog:[{id:'external',mode:'external'}]}}}};
  let aggregate=api.aggregateStatuses(states,list);
  assert.equal(aggregate.get('parent'),'running');assert.equal(aggregate.get('child'),'running');
  assert.equal(aggregate.get('other'),undefined);assert.equal(aggregate.get('unrelated'),'running');
  states.set('grandchild',{running:false,pendingInteraction:{kind:'approval'}});
  aggregate=api.aggregateStatuses(states,list);assert.equal(aggregate.get('parent'),'approval');assert.equal(aggregate.get('child'),'approval');
  states.set('grandchild',{running:false,completionUnread:true});aggregate=api.aggregateStatuses(states,list);
  assert.equal(aggregate.get('parent'),undefined);assert.equal(aggregate.get('child'),undefined);
  states.delete('child');aggregate=api.aggregateStatuses(states,list);assert.equal(aggregate.get('parent'),'running','native summary fallback');
  delete list.byId.child;list.projectionsBySession.parent.values.subagentCatalog=[];
  aggregate=api.aggregateStatuses(states,list);assert.equal(aggregate.get('parent'),undefined);
  // Catalog-only child relationships work even without a resident child row.
  states.set('catalogChild',{running:true});list.projectionsBySession.parent.values.subagentCatalog=[{id:'catalogChild',mode:'one-shot'}];
  assert.equal(api.aggregateStatuses(states,list).get('parent'),'running');
  // A malformed cycle must not hang or manufacture activity.
  list.projectionsBySession.catalogChild={values:{subagentCatalog:[{id:'parent',mode:'continuable'}]}};
  assert.equal(api.aggregateStatuses(states,list).get('parent'),'running');
  states.set('catalogChild',{running:false});assert.equal(api.aggregateStatuses(states,list).get('parent'),undefined);
});

test('preview exposes three visual styles, color variables, idle suppression, and paused state', () => {
  const {api} = apiFixture();
  const prefs = {...api.defaults, enabled: true, style: 'glow', intensity: .5, speed: 2, runningColor: '#112233'};
  const view = api.preview({prefs, status: 'running', paused: true});
  assert.equal(view.hidden, false);
  assert.match(view.className, /ds-sidebar-beam--glow/);
  assert.match(view.className, /ds-sidebar-beam--paused/);
  assert.equal(view['data-deepsearch-sidebar-beam'], 'running');
  assert.equal(view.style['--ds-sidebar-beam-color'], '#112233');
  assert.match(api.preview({prefs: {...prefs, reducedMotion: true}, status: 'running'}).className, /reduced-motion/);
  assert.match(api.preview({prefs, status: 'error'}).className, /reduced-motion/);
  assert.equal(api.preview({prefs, status: 'idle'}).hidden, true);
  assert.equal(api.preview({prefs, status: 'completed'}).hidden, true);
  assert.equal(api.preview({prefs: {...prefs, enabled: false}, status: 'running'}).hidden, true);
  assert.match(api.css, /--sweep/); assert.match(api.css, /--pulse/); assert.match(api.css, /--glow/);
  assert.match(api.css, /prefers-reduced-motion/); assert.match(api.css, /animation-play-state:paused/);
});

test('legacy sidebar enablement migrates independently of composer enablement', () => {
  const {api, window} = apiFixture(JSON.stringify({enabled: true, speed: 1, style: 'pulse', reducedMotion: true}));
  const store = api.createPreferenceStore(window.localStorage);
  assert.equal(store.getSnapshot().enabled, true);
  assert.equal(store.getSnapshot().composerEnabled, false);
  assert.equal(store.getSnapshot().speed, 2);
  assert.equal(api.preview({prefs:store.getSnapshot(), location:'composer'}).hidden, true);
  store.set({enabled:false, composerEnabled:true});
  assert.equal(api.preview({prefs:store.getSnapshot(), location:'sidebar'}).hidden, true);
  assert.equal(api.preview({prefs:store.getSnapshot(), location:'composer'}).hidden, false);
  assert.match(api.preview({prefs:store.getSnapshot(), location:'composer'}).className, /reduced-motion/);
  assert.equal(api.preview({prefs:store.getSnapshot(), location:'composer', status:'idle'}).hidden, true);
});

function domFixture(withSvg=false) {
  const listeners = new Map(), timers = new Map();
  let seq = 0, observer; const observers=[];
  function node(attrs={}, position='static') {
    return {attrs, position, children:[], nodeType:1, style:{setProperty(k,v){this[k]=v;}},
      getClientRects(){return this.hidden?[]:[{}];}, getBoundingClientRect(){return {width:200,height:60};}, addEventListener(k,fn){this.listener=fn;},removeEventListener(k,fn){if(this.listener===fn)this.listener=undefined;}, setAttribute(k,v){this.attrs[k]=v;}, getAttribute(k){return this.attrs[k];},
      removeAttribute(k){delete this.attrs[k];}, hasAttribute(k){return k in this.attrs;},
      appendChild(n){this.children.push(n);n.parentElement=this;return n;}, remove(){if(this.parentElement){this.parentElement.children=this.parentElement.children.filter(n=>n!==this);this.parentElement=null;}},
      matches(){return true;}, querySelector(){return null;}, closest(){return this.chat;}};
  }
  const body=node(), row=node({'data-row-key':'session:a'}), idle=node({'data-row-key':'session:b'}), card=node({},'relative');
  card.chat=node({'data-conversation-session':'a'});
  const rows=[row,idle], cards=[card];
  const document={body,head:body,visibilityState:'visible',createElement:()=>node(),querySelectorAll:s=>s.includes('data-composer-card')?cards:rows,
    addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)};
  if(withSvg)document.createElementNS=()=>node();
  const window={MutationObserver:class {constructor(cb){this.cb=cb;observers.push(this);observer??=this;}observe(){}disconnect(){this.disconnected=true;}},getComputedStyle:n=>({position:n.position}),setTimeout:(fn,ms)=>{timers.set(++seq,{fn,ms});return seq;},clearTimeout:id=>timers.delete(id)};
  return {document,window,body,row,idle,card,rows,cards,listeners,notify:records=>observer.cb(records),flush(max=Infinity){for(const [id,t] of [...timers])if(t.ms<=max){timers.delete(id);t.fn();}},timers,observers,get observer(){return observer;}};
}

test('mounts dual overlays, tracks current DOM identities and statuses, cleans up', () => {
  const {api}=apiFixture(), f=domFixture(), prefs=api.createPreferenceStore();
  let notify, unsubscribed=0;
  const states=new Map([['a',{running:true}],['b',{running:false}]]);
  const ctx={uiSession:{sessionStatus:{getSnapshot:()=>states,subscribe:fn=>{notify=fn;return ()=>unsubscribed++;}}}};
  const dispose=api.install({ctx,store:prefs,document:f.document,window:f.window});
  assert.equal(f.row.children.length,0); assert.equal(f.card.children.length,0);
  prefs.set({enabled:true,composerEnabled:true});
  assert.equal(f.row.children.length,1);assert.equal(f.idle.children.length,0);assert.equal(f.card.children.length,1);
  assert.equal(f.row.attrs['data-deepsearch-beam-target'],'relative');assert.equal(f.card.attrs['data-deepsearch-beam-target'],'native');
  const originalCardMark=f.card.children[0];
  originalCardMark.remove();
  f.notify([{type:'childList',target:f.card,addedNodes:[],removedNodes:[originalCardMark]}]);f.flush();
  assert.equal(f.card.children.length,1,'host removal of an owned marker must remount it');
  assert.notEqual(f.card.children[0],originalCardMark);
  const mark=f.row.children[0];assert.equal(mark.attrs['aria-hidden'],'true');
  f.document.visibilityState='hidden';f.listeners.get('visibilitychange')();assert.match(mark.className,/paused/);
  states.set('a',{running:false,pendingInteraction:{kind:'approval'}});notify();f.flush();assert.equal(mark.attrs['data-deepsearch-sidebar-beam'],'approval');
  prefs.set({enabled:false});assert.equal(f.row.children.length,0);assert.equal(f.card.children.length,1);
  f.card.chat.attrs['data-conversation-session']='b';f.notify([{type:'attributes'}]);f.flush();assert.equal(f.card.children.length,0);
  prefs.set({enabled:true});assert.equal(f.row.children.length,1);
  f.row.attrs['data-row-key']='session:b';f.notify([{type:'attributes'}]);f.flush();assert.equal(f.row.children.length,0);
  dispose();dispose();assert.equal(unsubscribed,1);assert.equal(f.listeners.size,0);assert.equal(f.body.children.length,0);assert.equal(f.observer.disconnected,true);
});

test('same-session running survives temporary invisibility, structural updates, approval, and rapid restart',()=>{
  const {api}=apiFixture(), f=domFixture(true), prefs=api.createPreferenceStore();
  prefs.set({enabled:true,composerEnabled:true});
  let notify; const states=new Map([['a',{running:true,completionUnread:false}]]);
  const dispose=api.install({ctx:{uiSession:{sessionStatus:{getSnapshot:()=>states,subscribe:fn=>{notify=fn;return()=>{};}}}},store:prefs,document:f.document,window:f.window});
  const row=f.row.children[0], card=f.card.children[0];
  function update(state){states.set('a',state);notify();f.flush(0);}
  // AgentStatus stays running across driver steps, tools, CLI and waits; there is no phase key.
  f.card.hidden=true;f.notify([{type:'attributes'}]);f.flush(0);
  assert.equal(f.card.children[0],card);
  for(const _ of ['thinking','tool','CLI','wait']){
    update({running:true,completionUnread:false});
    assert.equal(f.row.children[0],row);assert.equal(f.card.children[0],card);
  }
  update({running:true,pendingInteraction:{kind:'approval'},completionUnread:false});
  assert.equal(card.attrs['data-deepsearch-sidebar-beam'],'approval');
  update({running:true,completionUnread:false});assert.equal(card.attrs['data-deepsearch-sidebar-beam'],'running');
  update({running:false,completionUnread:true});assert.match(card.className,/--stopping/);
  update({running:true,completionUnread:false});assert.equal(f.card.children[0],card);assert.doesNotMatch(card.className,/--stopping/);f.flush();assert.equal(f.card.children[0],card);
  update({running:false,completionUnread:true});f.flush();assert.equal(f.card.children.length,0);assert.equal(f.row.children.length,0);
  update({running:true});const fresh=f.card.children[0];update({running:false});dispose();assert.equal(f.card.children.length,0);assert.equal(f.timers.size,0);assert.ok(f.observers.every(o=>o.disconnected));assert.notEqual(fresh,card);
});

test('sidebar and composer stay live for descendants and react to list-only changes',()=>{
  const {api}=apiFixture(), f=domFixture(true), prefs=api.createPreferenceStore();
  prefs.set({enabled:true,composerEnabled:true});
  const states=new Map([['a',{running:false}],['child',{running:true}],['nested',{running:false}]]);
  let list={byId:{a:{running:false},b:{running:false}},projectionsBySession:{}};
  let statusNotify,listNotify,statusDisposals=0,listDisposals=0;
  const ctx={uiSession:{sessionStatus:{getSnapshot:()=>states,subscribe:fn=>{statusNotify=fn;return()=>statusDisposals++;}}},sessions:{list:{getSnapshot:()=>list,subscribe:fn=>{listNotify=fn;return()=>listDisposals++;}}}};
  const dispose=api.install({ctx,store:prefs,document:f.document,window:f.window});
  assert.equal(f.row.children.length,0);assert.equal(f.card.children.length,0);
  list={...list,projectionsBySession:{a:{values:{subagentCatalog:[{id:'child',mode:'continuable'}]}},child:{values:{subagentCatalog:[{id:'nested',mode:'one-shot'}]}}}};
  listNotify();f.flush(0);
  const row=f.row.children[0],card=f.card.children[0];assert.ok(row&&card);assert.equal(f.idle.children.length,0);
  states.set('child',{running:false});states.set('nested',{running:true});statusNotify();f.flush(0);
  assert.equal(f.row.children[0],row);assert.equal(f.card.children[0],card);
  states.set('nested',{running:false,pendingInteraction:{kind:'approval'}});statusNotify();f.flush(0);
  assert.equal(row.attrs['data-deepsearch-sidebar-beam'],'approval');assert.equal(card.attrs['data-deepsearch-sidebar-beam'],'approval');
  states.set('nested',{running:false,completionUnread:true});statusNotify();f.flush(0);
  assert.match(row.className,/--stopping/);assert.match(card.className,/--stopping/);
  f.flush();assert.equal(f.row.children.length,0);assert.equal(f.card.children.length,0);
  // List fallback is explicit running, even before native status baseline exists.
  states.delete('child');list={...list,byId:{...list.byId,child:{origin:'subagent',parentId:'a',running:true}}};listNotify();f.flush(0);
  assert.equal(f.row.children.length,1);assert.equal(f.card.children.length,1);
  states.set('child',{running:false});statusNotify();f.flush(0);f.flush();assert.equal(f.card.children.length,0);
  states.set('child',{running:true});statusNotify();f.flush(0);assert.equal(f.card.children.length,1);
  // Removal of relationships must discard the previous aggregation, not retain active descendants.
  list={byId:{a:{running:false},b:{running:false}},projectionsBySession:{}};listNotify();f.flush(0);f.flush();assert.equal(f.card.children.length,0);assert.equal(f.row.children.length,0);
  dispose();dispose();assert.equal(statusDisposals,1);assert.equal(listDisposals,1);assert.equal(f.timers.size,0);assert.ok(f.observers.every(o=>o.disconnected));
});

test('install safely no-ops on unsupported host shape', () => {
  const {api}=apiFixture();assert.doesNotThrow(()=>api.install({ctx:{},document:domFixture().document}));
});

function rendererFixture() {
  const observers=[], timers=new Map(); let seq=0;
  const node = (tag='span') => ({tag, attrs:{}, children:[], style:{setProperty(k,v){this[k]=String(v);},removeProperty(k){delete this[k];}},
    setAttribute(k,v){this.attrs[k]=String(v);}, getAttribute(k){return this.attrs[k];},
    removeAttribute(k){delete this.attrs[k];}, appendChild(n){this.children.push(n);n.parentElement=this;},
    remove(){this.parentElement.children=this.parentElement.children.filter(n=>n!==this);this.parentElement=null;},addEventListener(k,fn){this.listener=fn;},removeEventListener(k,fn){if(this.listener===fn)this.listener=undefined;},dispatchEvent(e){this.listener?.(e);}});
  const host=node('div'), mark=node();host.appendChild(mark);
  mark.box={width:198,height:58};mark.getBoundingClientRect=()=>mark.box;
  host.computed={borderTopLeftRadius:'20px 15px',borderTopRightRadius:'8px',borderBottomRightRadius:'10%',borderBottomLeftRadius:'0px',
    borderLeftWidth:'1px',borderRightWidth:'1px',borderTopWidth:'1px',borderBottomWidth:'1px'};
  class Observer {constructor(cb){this.cb=cb;observers.push(this);}observe(n){this.target=n;}disconnect(){this.disconnected=true;}}
  const window={getComputedStyle:n=>n.computed,ResizeObserver:Observer,MutationObserver:Observer,setTimeout:fn=>{timers.set(++seq,fn);return seq},clearTimeout:id=>timers.delete(id)};
  return {mark,host,observers,timers,flush(){for(const [id,fn] of timers){timers.delete(id);fn();}},options:{window,document:{documentElement:node('html'),createElementNS:(_,tag)=>node(tag)}}};
}

test('sweep layers follow one elliptical perimeter with graduated, end-aligned normalized dash lengths', () => {
  const {api}=apiFixture(), {mark,options}=rendererFixture();
  api.renderBeam(mark,api.preview({prefs:{enabled:true}}),options);
  const svg=mark.children[0], paths=svg.children;
  assert.equal(svg.attrs.viewBox,'0 0 198 58');
  assert.equal(svg.attrs['aria-hidden'],'true');
  assert.equal(mark.attrs['data-deepsearch-sidebar-beam'],'running');
  const d=paths[0].attrs.d;
  // The path inset and host borders are subtracted from each actual CSS radius.
  assert.match(d,/^M 19 -0.5 H 191 A 7.5 7.5 0 0 1 198.5 7/);
  assert.match(d,/A 19.5 5.5 0 0 1/);
  assert.match(d,/A 19.5 14.5 0 0 1 19 -0.5 Z$/);
  assert.ok(paths.every(p=>p.tag==='path' && p.attrs.d===d && p.attrs.pathLength==='100'));
  const tails=paths.filter(p=>p.attrs.class==='ds-sidebar-beam__sweep');
  assert.ok(tails.length>=8);
  let previous=100;
  for(const p of tails){const [dash,gap]=p.attrs['stroke-dasharray'].split(' ').map(Number);
    assert.ok(dash<previous);previous=dash;assert.ok(Math.abs(dash+gap-100)<1e-8);
    assert.equal(p.style['--ds-beam-length'],dash+'px');}
  assert.ok(Number(tails[1].attrs.opacity)<Number(tails.at(-1).attrs.opacity));
  assert.ok(api.css.includes('stroke-dashoffset:calc(var(--ds-beam-length) - 100px)'));
  assert.doesNotMatch(api.css,/animateMotion|conic-gradient/);
});

test('rounded perimeter fits oversized radii and uses straight segments for square corners',()=>{
  const {api}=apiFixture();
  assert.equal(api.roundedPerimeterPath(100,40,0,0),'M 0 0 H 100 L 100 0 V 40 L 100 40 H 0 L 0 40 V 0 L 0 0 Z');
  assert.match(api.roundedPerimeterPath(100,40,100,0),/^M 20 0 H 80 A 20 20/);
});

test('renderBeam reuses SVG on preference update, responds to resize and radius changes, and disposes observers',()=>{
  const {api}=apiFixture(), f=rendererFixture(), {mark,host,observers,options}=f;
  const view=(patch={},status='running',paused=false)=>api.preview({prefs:{enabled:true,...patch},status,paused});
  api.renderBeam(mark,view(),options);
  const svg=mark.children[0], original=svg.children[0].attrs.d;
  assert.equal(observers.length,3);
  api.renderBeam(mark,view({style:'pulse',speed:2,runningColor:'#abcdef'},'running',true),options);
  assert.equal(mark.children[0],svg);assert.equal(observers.length,3);
  assert.match(mark.className,/--pulse.*--paused/);assert.equal(mark.style['--ds-sidebar-beam-speed'],'2s');
  mark.box={width:118,height:38};observers[0].cb();
  assert.equal(svg.attrs.viewBox,'0 0 118 38');assert.notEqual(svg.children[0].attrs.d,original);
  const resized=svg.children[0].attrs.d;host.computed.borderTopLeftRadius='3px';observers[1].cb();
  assert.notEqual(svg.children[0].attrs.d,resized);
  const beforeTheme=svg.children[0].attrs.d;host.computed.borderTopLeftRadius='24px 12px';host.computed.borderTopWidth='4px';observers[2].cb();
  assert.notEqual(svg.children[0].attrs.d,beforeTheme);assert.match(svg.children[0].attrs.d,/^M 23 -2 /);
  api.renderBeam(mark,view({reducedMotion:true}),options);assert.match(mark.className,/--reduced-motion/);
  api.renderBeam(mark,view(),options);
  api.renderBeam(mark,null,options);
  assert.match(mark.className,/--stopping/);
  assert.equal(mark.children[0],svg);assert.equal(mark.attrs['data-deepsearch-sidebar-beam'],'running');
  api.renderBeam(mark,view(),options);assert.equal(mark.children[0],svg);assert.equal(f.timers.size,0);assert.doesNotMatch(mark.className,/--stopping/);
  api.renderBeam(mark,null,options);
  mark.dispatchEvent({type:'transitionend',propertyName:'opacity'});
  api.renderBeam(mark,null,options);
  assert.equal(mark.children.length,0);assert.equal(mark.__dsBeamRenderer,undefined);
  assert.ok(observers.every(o=>o.disconnected));
  const disposedGeometry=svg.children[0].attrs.d;mark.box={width:100,height:100};observers[0].cb();
  assert.equal(svg.children[0].attrs.d,disposedGeometry);
  api.renderBeam(mark,view({},'approval'),options);assert.notEqual(mark.children[0],svg);
  assert.equal(mark.attrs['data-deepsearch-sidebar-beam'],'approval');
  api.renderBeam(mark,view({},'completed'),options);assert.equal(mark.children.length,1);f.flush();assert.equal(mark.children.length,0);
  assert.ok(observers.every(o=>o.disconnected));
  api.renderBeam(mark,view({reducedMotion:true}),options);api.renderBeam(mark,null,options);assert.equal(mark.children.length,0);assert.equal(f.timers.size,0);
});
