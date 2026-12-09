import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const window={};for(const file of ['settings-panel.js','sidebar-beam.js'])vm.runInNewContext(readFileSync(new URL('../'+file,import.meta.url),'utf8'),{window});
function harness(){
 let reset=0,states=['','会话搜索'],stateIndex=0;
 const React={createElement:(tag,props,...children)=>({tag,props:props||{},children}),useSyncExternalStore:(_,get)=>get(),useState:initial=>{const i=stateIndex++;return [states[i]===undefined?initial:states[i],next=>states[i]=next]},useEffect:()=>{}};
 const store=(initial)=>{let state=initial;return {subscribe:()=>()=>{},getSnapshot:()=>state,set:next=>state=next,setEnabled:enabled=>state={...state,enabled},setDefault:defaultHistory=>state={...state,defaultHistory},clear:()=>state={...state,entries:[]},getError:()=>''};};
 const stores={appearance:store({mode:'custom',color:'#123456',opacity:85,blur:12}),history:store({defaultHistory:false,entries:[{query:'test'}]}),unread:store({enabled:true}),locator:store({enabled:false}),shortcut:store({supported:false,enabled:false})};
 const panel=window.__DeepSearchSettingsPanel.createPanel(React,stores,()=>reset++,BeamControls=>BeamControls, name=>'/assets/'+name+'.png');
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join('');
 const render=()=>{stateIndex=0;return panel();};
 const find=(predicate)=>walk(render()).find(predicate);
 const clickTab=title=>find(n=>n.props.role==='tab'&&n.children?.[0]===title).props.onClick();
 const renderNode=node=>{if(!node||typeof node!=='object')return node;if(typeof node.tag==='function')return renderNode(node.tag(node.props));return {...node,children:(node.children||[]).map(renderNode)};};
 return {stores,find,text,walk,renderNode,clickTab,sections:()=>walk(render()).filter(n=>n.tag==='section').map(n=>n.props['aria-label']),reset:()=>reset};
}
test('settings expose six categories, navigation, and cross-category search',()=>{const x=harness();assert.deepEqual(x.sections(),['会话搜索']);x.clickTab('项目与文件');assert.deepEqual(x.sections(),['项目与文件']);x.clickTab('关于');assert.deepEqual(x.sections(),['关于']);x.find(n=>n.props.type==='search').props.onChange({target:{value:'Git'}});assert.deepEqual(x.sections(),['项目与文件','关于']);const image=x.find(n=>n.tag==='img');assert.equal(image.props.src,'/assets/project-files.png');assert.equal(image.props.alt,'项目文件搜索界面示例');x.find(n=>n.props.type==='search').props.onChange({target:{value:'定位'}});assert.deepEqual(x.sections(),['侧栏增强']);x.find(n=>n.props.type==='search').props.onChange({target:{value:'nonexistent'}});assert.equal(x.sections().length,0);});
test('settings update shared existing stores and reset layout',()=>{const x=harness();x.clickTab('窗口外观');x.find(n=>n.tag==='select').props.onChange({target:{value:'theme'}});assert.equal(x.stores.appearance.getSnapshot().mode,'theme');x.clickTab('会话搜索');const sw=x.find(n=>n.tag==='button'&&n.props.role==='switch');sw.props.onClick();assert.equal(x.stores.history.getSnapshot().defaultHistory,true);x.find(n=>n.tag==='button'&&x.text(n)==='清空搜索历史').props.onClick();assert.equal(x.stores.history.getSnapshot().entries.length,0);x.clickTab('窗口外观');x.find(n=>n.tag==='button'&&x.text(n)==='重置窗口大小').props.onClick();assert.equal(x.reset(),1);x.clickTab('会话搜索');const disabled=x.find(n=>n.props.role==='switch'&&n.props.disabled);assert.ok(disabled);assert.equal(disabled.props['aria-checked'],false);const panelCss=x.find(n=>n.tag==='style').children[0];assert.match(panelCss,/ds-supertools-switch::before/);assert.match(panelCss,/aria-checked=true/);assert.match(panelCss,/focus-visible/);assert.match(panelCss,/prefers-reduced-motion:reduce/);assert.match(panelCss,/background:light-dark\(#e5e7eb,#374151\)!important/);assert.match(panelCss,/background:light-dark\(#fff,#111827\)!important/);assert.match(panelCss,/background:light-dark\(#2563eb,#60a5fa\)!important/);assert.match(panelCss,/box-shadow:0 0 0 2px/);assert.match(panelCss,/appearance:none!important/);});
test('configuration and usage instructions precede screenshots and appearance preview',()=>{
 const x=harness();
 for(const title of ['会话搜索','侧栏增强','项目与文件','窗口外观']) {
   x.clickTab(title);
   const section=x.find(n=>n.tag==='section');
   const children=section.children.filter(Boolean);
   const firstPreview=children.findIndex(n=>n.tag==='figure'||n.props?.className==='ds-supertools-appearance-sample'||n.props?.className==='ds-supertools-preview-pair');
   assert.ok(firstPreview>1,title);
   assert.ok(children.slice(firstPreview).every(n=>n.tag==='figure'||n.props?.className==='ds-supertools-appearance-sample'||n.props?.className==='ds-supertools-preview-pair'),title);
   if(title==='项目与文件') assert.equal(children[1].tag,'p');
   else assert.ok(children.slice(1,firstPreview).some(n=>n.tag==='label'),title);
   if(title==='侧栏增强'){const pair=children.find(n=>n.props?.className==='ds-supertools-preview-pair');assert.ok(pair);assert.equal(pair.children.length,2);assert.ok(pair.children.every(n=>n.props?.className==='ds-supertools-preview'));assert.match(pair.children[1].children[0].props.alt,/当前会话整行泛光/);assert.match(pair.children[1].children[2].children[0],/当前会话整行泛光/);const panelCss=x.find(n=>n.tag==='style').children[0];assert.match(panelCss,/ds-supertools-preview-pair/);assert.match(panelCss,/flex-wrap:wrap/);assert.match(panelCss,/max-width:280px/)}
 }
});
test('beam settings use shared preferences and a fictional preview',()=>{
 const actual=window.__DeepSearchSidebarBeam, store=actual.createPreferenceStore(), calls=[], effects=[];
 const beam={...actual,renderBeam:(node,view)=>calls.push({node,view})};
 const React={createElement:(tag,props,...children)=>({tag,props:props||{},children}),useSyncExternalStore:(_,get)=>get(),useRef:()=>({current:{}}),useEffect:fn=>effects.push(fn)};
 const Controls=window.__DeepSearchSettingsPanel.createBeamControls(React,store,beam);
 const walk=node=>node&&typeof node==='object'?[node,...(node.children||[]).flatMap(walk)]:[];
 const find=predicate=>walk(Controls()).find(predicate);
 const switches=()=>walk(Controls()).filter(n=>n.props.role==='switch');
 const mount=group=>{calls.length=0;effects.length=0;const marks=walk(group).filter(n=>typeof n.tag==='function');const nodes=marks.map(n=>n.tag(n.props));const cleanup=effects.map(fn=>fn()).filter(Boolean);const views=calls.map(c=>c.view);cleanup.forEach(fn=>fn());assert.equal(calls.filter(c=>c.view===null).length,marks.length);assert.ok(nodes.every(n=>n.tag==='span'&&n.props['aria-hidden']===true));return views.filter(v=>!v.hidden);};
 assert.equal(store.getSnapshot().enabled,false);
 assert.equal(store.getSnapshot().composerEnabled,false);
 assert.ok(find(n=>n.props['aria-label']==='模拟会话预览'));
 for(const label of ['侧栏会话行预览','输入框预览']) {
   const group=find(n=>n.props['aria-label']===label);
   assert.ok(group);
   const views=mount(group);
   assert.deepEqual(views.map(v=>v.status),['running','approval']);
   assert.ok(group.children.filter(n=>n.tag==='div').every(n=>n.props.style.position==='relative'&&n.props.style.borderRadius>0));
 }
 assert.equal(switches().length,3);
 assert.deepEqual(switches().map(n=>n.props['aria-label']),['侧栏会话流光','输入框流光','减少动态效果']);
 const period=find(n=>n.tag==='input'&&n.props.type==='range'&&n.props.max===12);
 assert.equal(period.props.min,2); assert.equal(period.props.max,12); assert.equal(period.props.step,.5);
 switches()[1].props.onClick();
 assert.equal(store.getSnapshot().composerEnabled,true);
 assert.equal(store.getSnapshot().enabled,false);
 assert.equal(beam.preview({prefs:store.getSnapshot()}).hidden,true);
 assert.equal(beam.preview({prefs:store.getSnapshot(),location:'composer'}).hidden,false);
 switches()[0].props.onClick();
 switches()[1].props.onClick();
 assert.equal(store.getSnapshot().enabled,true);
 assert.equal(store.getSnapshot().composerEnabled,false);
 assert.equal(beam.preview({prefs:store.getSnapshot()}).hidden,false);
 assert.equal(beam.preview({prefs:store.getSnapshot(),location:'composer'}).hidden,true);
 find(n=>n.tag==='select').props.onChange({target:{value:'pulse'}});
 assert.equal(store.getSnapshot().style,'pulse');
 assert.equal(mount(Controls()).filter(v=>v.className.includes('ds-sidebar-beam--pulse')).length,4);
 switches()[2].props.onClick();
 assert.equal(mount(Controls()).filter(v=>v.className.includes('ds-sidebar-beam--reduced-motion')).length,4);
 switches()[1].props.onClick();
 find(n=>n.tag==='button'&&n.children?.[0]==='恢复默认流光设置').props.onClick();
 assert.equal(store.getSnapshot().enabled,false);
 assert.equal(store.getSnapshot().composerEnabled,false);
 assert.equal(store.getSnapshot().reducedMotion,false);
});

test('About card renders premium hero, repository actions, and one expandable notes disclosure',()=>{
 const x=harness();
 x.clickTab('关于');
 const aboutNode=x.find(n=>n.tag==='function' || (typeof n.tag==='function' && n.tag.name==='AboutCard'));
 assert.ok(aboutNode);
 const about=x.renderNode(aboutNode);
 const nodes=x.walk(about);
 assert.equal(about.props.className,'ds-supertools-about ds-supertools-about-premium');
 const hero=nodes.find(n=>n.props?.className==='ds-supertools-about-hero');
 assert.ok(hero);
 const mark=nodes.find(n=>n.props?.className==='ds-supertools-about-mark');
 assert.ok(mark);
 const markSvg=mark.children.find(n=>n.tag==='svg');
 assert.ok(markSvg.children.some(n=>n.tag==='rect'&&n.props.fill==='#0f2735'));
 assert.ok(markSvg.children.some(n=>n.tag==='circle'&&n.props.stroke==='#8ee2d0'));
 assert.equal(nodes.find(n=>n.props?.className==='ds-supertools-about-capabilities').props['aria-label'],'核心能力');
 const repo=nodes.find(n=>n.props?.className?.includes('ds-supertools-about-repo'));
 assert.ok(repo, nodes.filter(n=>typeof n.props?.className==='string').map(n=>n.props.className).join('|'));
 const links=repo.children.flatMap(n=>n.props?.className==='ds-supertools-about-actions'?n.children:[]).filter(n=>n.tag==='a');
 assert.deepEqual(links.map(n=>n.props.href),['https://github.com/luorenyu/dsh-supertools','https://github.com/luorenyu/dsh-supertools/issues','https://github.com/luorenyu/dsh-supertools/pulls']);
 const disclosure=nodes.find(n=>n.tag==='button'&&n.children?.[0]==='展开版本说明');
 assert.equal(disclosure.props['aria-expanded'],false);
 assert.equal(typeof disclosure.props.onClick,'function');
 assert.equal(nodes.some(n=>n.tag==='ul'),false);
});
const settingsSource=readFileSync(new URL('../settings-panel.js',import.meta.url),'utf8');
test('About card uses fixed public endpoint with bounded private request and safe count',()=>{
 assert.match(settingsSource,/https:\/\/api\.github\.com\/repos\/luorenyu\/dsh-supertools/);
 assert.match(settingsSource,/credentials:'omit'/); assert.match(settingsSource,/referrerPolicy:'no-referrer'/); assert.match(settingsSource,/redirect:'error'/);
 assert.match(settingsSource,/4500/); assert.match(settingsSource,/controller\?\.abort\(\)/);
 assert.match(settingsSource,/Number\.isInteger\(data\?\.stargazers_count\)/); assert.match(settingsSource,/data\.stargazers_count>=0/);
 assert.match(settingsSource,/const responseData = Promise\.resolve\(request\)\.then/); assert.match(settingsSource,/Promise\.race\(\[responseData,timeout\]/);
 assert.match(settingsSource,/复制失败，请手动复制/); assert.match(settingsSource,/https:\/\/github\.com\/luorenyu\/dsh-supertools/);
 assert.match(settingsSource,/ds-supertools-about-premium/);
 assert.match(settingsSource,/把复杂工作，收进一处。/); assert.match(settingsSource,/核心能力/); assert.match(settingsSource,/GitHub · Star/); assert.match(settingsSource,/复制 GitHub 仓库地址/); assert.match(settingsSource,/隐私 · 兼容/);
 assert.match(settingsSource,/新增原生 SuperTools 设置，统一偏好存储与可搜索分组。/); assert.match(settingsSource,/会话行与输入框边缘流光可独立配置。/); assert.match(settingsSource,/用主题色两秒辉光，在侧栏中平滑定位当前会话。/); assert.match(settingsSource,/关联子代理运行时，保持会话与输入框流光活跃。/);
 assert.match(settingsSource,/DSH ≥0\.2\.2-rc\.3 <0\.2\.3 · rc\.5 tested/);
});
