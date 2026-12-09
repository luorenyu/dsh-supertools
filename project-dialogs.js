/* Classic script: the host supplies React, the shared content search, and its editor adapter. */
(function (global) {
  'use strict';

  function install(options) {
    const {ctx, React, api, search, getEditor, gitUI, appearanceStyle, loadAppearance, dialogLayout, baseCss = '', onShow} = options;
    const h = React.createElement, listeners = new Set();
    let disposed = false, epoch = 0, fileTimer, fileControl, contextControl, openControl, previewFile;
    let shared = search.getSnapshot(), criteria = criteriaKey(shared), scope = scopeKey(shared);
    let previousFocus = null, panelNode = null, inputNode = null, restoreScroll = null, pinControl;
    let returnPoint = null, pinned = null, showPinned = false, pinnedError = '';
    const freshFiles = () => ({files:[], root:'', busy:false, searched:false, truncated:false, warnings:[], coverage:null, index:-1});
    const fileFields = value => ({query:value.query || '', directory:value.directory || '', include:value.include || '', exclude:value.exclude || '', changedOnly:!!value.changedOnly});
    let state = {visible:false, mode:'content', launcher:false, ...fileFields(shared), composing:false,
      result:freshFiles(), preview:null, previewError:'', previewBusy:false, error:'', opening:false, appearance:null, filterScope:'project', maskEnabled:false, maskDraft:'', advanced:false, revision:0};
    const subscribe = listener => {listeners.add(listener); return () => listeners.delete(listener);};
    const snapshot = () => state;
    function publish(patch) {
      if (disposed) return;
      state = {...state, ...patch, revision:state.revision + 1};
      for (const listener of listeners) listener();
    }
    function scopeKey(value) {return JSON.stringify([value.sessionId || '', value.root || '', value.stamp || '']);}
    function criteriaKey(value) {return JSON.stringify([value.query, value.caseSensitive, value.wholeWord, value.regex, value.directory, value.include, value.exclude, value.changedOnly, value.composing]);}
    function scopeNow() {return search.getSnapshot();}
    function valid(owner, id, root, controller) {
      const current = scopeNow();
      return !disposed && state.visible && epoch === owner && !controller?.signal.aborted && current.sessionId === id && current.root === root;
    }
    function cancelContext() {contextControl?.abort(); contextControl = undefined; previewFile = undefined;}
    function invalidate() {
      epoch++; clearTimeout(fileTimer); fileControl?.abort(); fileControl = undefined;
      cancelContext(); openControl?.abort(); openControl = undefined;
    }
    function selectedRow() {
      return state.mode === 'files' ? state.result.files[state.result.index] : search.rows()[shared.index];
    }
    function busy() {return state.mode === 'files' ? state.result.busy : !!shared.busy;}
    function setLease(value) {search.lease('dialog', value);}
    function clearTransient() {publish({preview:null, previewError:'', previewBusy:false, error:'', opening:false});}

    function scheduleFiles() {
      clearTimeout(fileTimer);
      if (!state.visible || state.mode !== 'files' || state.composing) return;
      const current = scopeNow();
      if (!current.sessionId || !current.root) return;
      publish({result:{...freshFiles(), busy:true}});
      fileTimer = setTimeout(loadFiles, 180);
    }
    async function loadFiles() {
      const current = scopeNow(), id = current.sessionId, root = current.root, owner = epoch;
      if (!state.visible || state.mode !== 'files' || state.composing || !id || !root || disposed) return;
      const controller = fileControl = new AbortController();
      const body = {sessionId:id, query:state.query, directory:state.directory, include:state.include, exclude:state.exclude, ...(state.changedOnly ? {changedOnly:true} : {})};
      try {
        const value = await api('project-filenames', body, controller.signal);
        if (!valid(owner, id, root, controller) || state.mode !== 'files') return;
        if (value.root !== root) throw new Error('项目目录已变化，请重新打开搜索');
        if (!Array.isArray(value.files) || value.files.some(file => typeof file?.path !== 'string')) throw new Error('文件名搜索接口返回异常');
        publish({result:{files:value.files, root, index:value.files.length ? 0 : -1, busy:false, searched:true,
          truncated:!!value.truncated, warnings:value.warnings || [], coverage:value.coverage || null}});
        loadContext();
      } catch (failure) {
        if (valid(owner,id,root,controller)) publish({error:failure.message || '文件名搜索失败', result:{...freshFiles(), searched:true}});
      } finally {if (fileControl === controller) fileControl = undefined;}
    }
    async function loadContext() {
      const row = selectedRow(), current = scopeNow();
      if (!state.visible || !row || busy() || !current.sessionId || !current.root) {
        cancelContext();
        if (state.preview || state.previewBusy || state.previewError) publish({preview:null, previewError:'', previewBusy:false});
        return;
      }
      const owner = epoch, id = current.sessionId, root = current.root, mode = state.mode, path = row.path;
      const key = JSON.stringify([id,root,path]);
      if (previewFile?.key === key) {
        if (previewFile.value) publish({preview:{...previewFile.value, selectedLine:row.line || 1}, previewBusy:false});
        return; // Reuse both a completed file and an in-flight read; selection is read again on completion.
      }
      cancelContext();
      const controller = contextControl = new AbortController(), entry = previewFile = {key};
      publish({preview:null, previewError:'', previewBusy:true});
      try {
        const value = await api('editor-read', {sessionId:id, path, root}, controller.signal);
        if (!valid(owner,id,root,controller) || state.mode !== mode || selectedRow()?.path !== path || previewFile !== entry) return;
        if (value.root !== root || value.path !== path || typeof value.text !== 'string' || value.text.length > 524288) throw new Error('完整文件读取接口返回异常');
        entry.value = {root,path,fromLine:1,lines:value.text.split(/\r?\n/),text:value.text,revision:value.version};
        publish({preview:{...entry.value, selectedLine:selectedRow()?.line || 1}, previewBusy:false});
        if (typeof value.version === 'string') {
          let diff;
          try {diff = await api('project-git-diff',{sessionId:id,root,path,revision:value.version},controller.signal);} catch { /* Keep the full preview usable if optional Git metadata fails. */ }
          if (!valid(owner,id,root,controller) || state.mode !== mode || selectedRow()?.path !== path || previewFile !== entry) return;
          if (diff?.root === root && diff.path === path && diff.revision === value.version && Array.isArray(diff.hunks)) {
            entry.value = {...entry.value,hunks:diff.hunks};
            publish({preview:{...entry.value,selectedLine:selectedRow()?.line || 1}});
          } else {
            entry.value = {...entry.value,gitUnavailable:true};
            publish({preview:{...entry.value,selectedLine:selectedRow()?.line || 1}});
          }
        }
      } catch (failure) {
        if (valid(owner,id,root,controller) && state.mode === mode && selectedRow()?.path === path && previewFile === entry) {
          previewFile = undefined;
          const reason = failure.code === 'FILE_TOO_LARGE' || failure.code === 'EDITOR_FILE_TOO_LARGE' ? '文件超过安全读取上限（512 KiB）' : failure.message || '读取失败';
          publish({preview:null, previewError:reason, previewBusy:false});
        }
      } finally {if (contextControl === controller) contextControl = undefined;}
    }
    function select(index) {
      if (busy() || state.opening) return;
      if (state.mode === 'files') {
        if (!state.result.files[index]) return;
        publish({result:{...state.result,index}}); loadContext();
      } else search.select(index);
    }
    function capture() {
      const {mode,launcher,filterScope,maskEnabled,maskDraft,advanced,result} = state;
      return {scope:scopeKey(shared),shared,dialog:{mode,launcher,filterScope,maskEnabled,maskDraft,advanced,...fileFields(state),result},
        scroll:panelNode?.querySelector('.deepsearch-results')?.scrollTop || 0};
    }
    function returnToSearch() {
      const point = returnPoint;
      if (!point || point.scope !== scopeKey(scopeNow()) || disposed) return;
      invalidate();
      if (!state.visible) previousFocus = global.document?.activeElement;
      if (point.dialog.mode === 'content' && !search.restore?.(point.shared)) return;
      restoreScroll = point.scroll;
      publish({...point.dialog,visible:true,preview:null,previewError:'',previewBusy:false,error:'',opening:false,composing:false});
      onShow?.(); setLease(true); loadContext(); inputNode?.focus();
    }
    function finishOpen(point) {returnPoint = point; close(false);}
    async function openSelected(index) {
      if (disposed || !state.visible || busy() || state.opening || shared.opening || state.composing || shared.composing) return;
      if (index !== undefined) select(index);
      const row = selectedRow(), current = scopeNow();
      if (!row || !current.sessionId || !current.root) return;
      if (state.mode === 'files' && state.result.root !== current.root) return;
      const owner = epoch, id = current.sessionId, root = current.root, mode = state.mode;
      const point = capture(), controller = openControl = new AbortController();
      publish({opening:true,error:''});
      try {
        if (mode === 'content') {
          const success = await search.open(shared.index, {signal:controller.signal});
          if (valid(owner,id,root,controller) && success === true && !scopeNow().error) finishOpen(point);
        } else {
          const value = await api('project-file-resolve', {sessionId:id,path:row.path,root},controller.signal);
          if (!valid(owner,id,root,controller)) return;
          if (value.root !== root) throw new Error('项目目录已变化，请重新打开搜索');
          if (typeof value.path !== 'string' || !value.path.startsWith('/') || !Number.isSafeInteger(value.line) || value.line < 1) throw new Error('文件定位接口返回异常');
          const editor = getEditor();
          if (typeof editor?.openFile !== 'function') throw new Error('独立编辑器暂不可用，请刷新后重试');
          if (!valid(owner,id,root,controller)) return;
          await editor.openFile({sessionId:id,cwd:root},value.path,undefined,{line:value.line,relativePath:row.path,keyword:undefined,signal:controller.signal});
          if (valid(owner,id,root,controller)) finishOpen(point);
        }
      } catch (failure) {if (valid(owner,id,root,controller)) publish({error:failure.message || '无法打开文件'});}
      finally {if (valid(owner,id,root,controller)) publish({opening:false}); if (openControl === controller) openControl = undefined;}
    }
    function edit(patch) {
      invalidate(); clearTransient();
      if (state.mode === 'content') search.update(patch);
      else {publish({...patch,result:freshFiles()}); scheduleFiles();}
    }
    function switchMode(mode) {
      if (mode === state.mode) return;
      invalidate(); clearTransient();
      if (mode === 'content') {
        const fields = fileFields(state);
        publish({mode,composing:false});
        search.update({...fields,composing:false});
        loadContext();
      } else {publish({mode,...fileFields(shared),composing:false,result:freshFiles()}); scheduleFiles();}
      inputNode?.focus();
    }
    function open(mode = 'content') {
      if (disposed) return;
      if (mode !== 'content' && mode !== 'files') throw new Error('未知项目搜索模式');
      invalidate(); restoreScroll = null;
      if (!state.visible) previousFocus = global.document?.activeElement;
      const appearance = loadAppearance ? loadAppearance() : {};
      shared = scopeNow(); criteria = criteriaKey(shared); scope = scopeKey(shared);
      publish({visible:true,mode,launcher:mode === 'files',...fileFields(shared),composing:false,result:freshFiles(),preview:null,previewError:'',previewBusy:false,error:'',opening:false,appearance,filterScope:shared.exclude ? 'custom' : shared.directory ? 'directory' : 'project',maskEnabled:!!shared.include,maskDraft:shared.include || '',advanced:!!shared.exclude});
      onShow?.(); setLease(true);
      if (mode === 'files') scheduleFiles(); else loadContext();
      inputNode?.focus();
    }
    function close(restoreFocus = true) {
      if (disposed) return;
      invalidate(); restoreScroll = null; publish({visible:false,composing:false,result:freshFiles(),preview:null,previewError:'',previewBusy:false,error:'',opening:false});
      if (scopeNow().composing) search.update({composing:false});
      setLease(false);
      if (restoreFocus && previousFocus?.isConnected) previousFocus.focus?.();
      previousFocus = null;
    }
    function resetScope() {
      returnPoint = pinned = null; showPinned = false; pinnedError = ''; pinControl?.abort();
      close(); shared = scopeNow(); criteria = criteriaKey(shared); scope = scopeKey(shared);
      publish({...fileFields({}),result:freshFiles(),preview:null});
    }
    const offSearch = search.subscribe(() => {
      const before = shared, next = scopeNow(), nextScope = scopeKey(next), nextCriteria = criteriaKey(next);
      shared = next;
      if (nextScope !== scope) {
        const initialRoot = before.sessionId === next.sessionId && !before.root && !!next.root && before.stamp === next.stamp;
        scope = nextScope; criteria = nextCriteria;
        if (!initialRoot) {resetScope(); return;}
        invalidate(); clearTransient();
        if (state.visible && state.mode === 'files') scheduleFiles();
      } else if (nextCriteria !== criteria) {
        criteria = nextCriteria;
        if (state.mode === 'content') {invalidate(); clearTransient();}
      }
      publish({});
      if (state.visible && state.mode === 'content' && (before.index !== next.index || before.files !== next.files || before.busy !== next.busy || before.root !== next.root)) loadContext();
    });

    function Mark({text = '', ranges = []}) {
      const parts = []; let end = 0;
      for (const range of ranges) {
        if (!Array.isArray(range) || !Number.isSafeInteger(range[0]) || !Number.isSafeInteger(range[1]) || range[0] < end || range[1] <= range[0] || range[1] > text.length) continue;
        parts.push(text.slice(end,range[0]),h('mark',{key:range[0]},text.slice(range[0],range[1]))); end = range[1];
      }
      parts.push(text.slice(end)); return h(React.Fragment,null,...parts);
    }
    const css = '.deepsearch-project-dialog{width:min(700px,calc(100vw - 32px))}.deepsearch-project-dialog .deepsearch-search{padding:14px 18px;gap:10px}.deepsearch-project-dialog .deepsearch-search>input{font-size:16px}.deepsearch-dialog-options{display:flex;gap:6px;padding:0 18px 10px;align-items:center}.deepsearch-dialog-options button{border:1px solid var(--ds-line);border-radius:var(--dsw-radius-sm,8px);background:transparent;padding:3px 7px;font-size:11px}.deepsearch-dialog-options button[aria-pressed=true]{background:var(--ds-hover);font-weight:600}.deepsearch-dialog-filters{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:0 18px 10px}.deepsearch-dialog-filters label{display:flex;align-items:center;gap:6px;min-width:0;font-size:10px;color:var(--ds-muted)}.deepsearch-dialog-filters label:first-child{grid-column:1/-1}.deepsearch-dialog-filters input{min-width:0;flex:1;background:transparent;border:1px solid var(--ds-line);border-radius:var(--dsw-radius-sm,8px);padding:5px 7px;outline-offset:1px;font-size:11px}.deepsearch-project-dialog .deepsearch-results{max-height:min(290px,34vh);min-height:60px}.deepsearch-project-dialog .deepsearch-result{padding:6px 10px;gap:8px;align-items:center}.deepsearch-dialog-group{padding:8px 10px 4px;font-size:11px;font-weight:600;overflow-wrap:anywhere;color:var(--ds-muted)}.deepsearch-project-dialog .deepsearch-snippet{font-size:11px;line-height:1.6;white-space:pre;overflow:hidden;text-overflow:ellipsis}.deepsearch-project-dialog mark{background:light-dark(#ffdf76,#e8bf58);color:light-dark(#332700,#211900);border-radius:var(--dsw-radius-xs,4px)}.deepsearch-dialog-line{flex:none;min-width:28px;text-align:right;color:var(--ds-muted);font:10px monospace}.deepsearch-dialog-path{font-size:12px;overflow-wrap:anywhere}.deepsearch-dialog-preview{border-top:1px solid var(--ds-line);padding:9px 18px;max-height:180px;overflow:auto;flex-shrink:0}.deepsearch-dialog-preview-title{font-size:10px;color:var(--ds-muted);margin-bottom:5px;overflow-wrap:anywhere}.deepsearch-dialog-preview pre{font:11px/1.65 ui-monospace,monospace;margin:0;white-space:pre}.deepsearch-dialog-context-line{display:flex;gap:12px}.deepsearch-dialog-context-line[data-current=true]{background:var(--ds-hover)}.deepsearch-dialog-preview-placeholder{font-size:11px;color:var(--ds-muted);padding:7px 0}.deepsearch-project-dialog .deepsearch-footer{padding:9px 18px}.deepsearch-project-dialog .deepsearch-caption{padding:8px 18px}.deepsearch-project-dialog .deepsearch-error,.deepsearch-project-dialog .deepsearch-warning{overflow-wrap:anywhere}.deepsearch-project-dialog .deepsearch-toolbar{padding-bottom:8px}@media(max-width:520px){.deepsearch-dialog-filters{grid-template-columns:1fr}.deepsearch-dialog-filters label:first-child{grid-column:auto}.deepsearch-project-dialog{width:calc(100vw - 20px)}}';

    function literalRanges(text, query, sensitive = false) {
      if (!query) return [];
      let haystack = '', offset = 0; const starts = [], ends = [];
      for (const point of text) {const folded = sensitive ? point : point.toLowerCase(); for (let i=0;i<folded.length;i++) {starts.push(offset);ends.push(offset+point.length);} haystack += folded; offset += point.length;}
      const needle = sensitive ? query : query.toLowerCase(), ranges = []; let from = 0, at;
      while (ranges.length < 500 && (at = haystack.indexOf(needle, from)) !== -1) {const range=[starts[at],ends[at+needle.length-1]];if(!ranges.length || range[0]>=ranges[ranges.length-1][1])ranges.push(range);from = at + Math.max(1,needle.length);}
      return ranges;
    }
    function fullLineRanges(text,row) {
      if(typeof row?.text!=='string' || !Array.isArray(row.ranges))return [];
      if(row.text===text)return row.ranges;
      // rg snippets may have synthetic ellipses and rebased UTF-16 offsets. Only an unambiguous
      // exact fresh-text anchor can map them back; never execute server regexes in the browser.
      const mappings=new Map();
      for(const left of row.text.startsWith('…')?[0,1]:[0])for(const right of row.text.endsWith('…')?[0,1]:[0]) {
        const body=row.text.slice(left,row.text.length-right);if(!body)continue;
        const at=text.indexOf(body);if(at<0 || text.indexOf(body,at+1)!==-1)continue;
        const ranges=row.ranges.filter(range=>Array.isArray(range)&&Number.isSafeInteger(range[0])&&Number.isSafeInteger(range[1])&&range[0]>=left&&range[1]>range[0]&&range[1]<=row.text.length-right).map(([start,end])=>[at+start-left,at+end-left]);
        if(ranges.length)mappings.set(JSON.stringify(ranges),ranges);
      }
      return mappings.size===1?[...mappings.values()][0]:[];
    }
    function FullFilePreview({preview, current, filesMode, row}) {
      const viewport = React.useRef(null), [scroll, setScroll] = React.useState(0), [height,setHeight] = React.useState(320);
      const lineHeight = 20, virtual = preview.lines.length > 1000;
      const target = Math.max(1,Math.min(preview.lines.length,preview.selectedLine));
      const start = virtual ? Math.max(0,Math.min(preview.lines.length-1,Math.floor(scroll/lineHeight)-20)) : 0;
      const end = virtual ? Math.min(preview.lines.length,start+Math.ceil(height/lineHeight)+40) : preview.lines.length;
      const longest = React.useMemo(()=>preview.lines.reduce((max,text)=>Math.max(max,text.replace(/\t/g,'        ').length),0),[preview.lines]);
      React.useLayoutEffect(()=>{
        const element=viewport.current;if(!element)return;
        const update=()=>setHeight(element.clientHeight || 320);update();
        const observer=typeof global.ResizeObserver==='function'?new global.ResizeObserver(update):null;observer?.observe(element);
        return ()=>observer?.disconnect();
      },[preview.path]);
      React.useLayoutEffect(()=>{
        const element=viewport.current;if(!element)return;
        const top=(target-1)*lineHeight, available=element.clientHeight || height;
        element.scrollTop=Math.max(0,top-Math.max(0,(available-lineHeight)/2));
        element.scrollLeft=0;setScroll(element.scrollTop);
      },[preview.lines,target]);
      React.useLayoutEffect(()=>{
        const element=viewport.current, mark=element?.querySelector('[data-current=true] mark');
        if(!element||!mark)return;
        const box=element.getBoundingClientRect(),hit=mark.getBoundingClientRect();
        if(hit.right>box.right-16)element.scrollLeft+=hit.right-box.right+16;
        else if(hit.left<box.left+16)element.scrollLeft=Math.max(0,element.scrollLeft+hit.left-box.left-16);
      },[start,end,target,preview.lines,current.query,current.regex]);
      const changes = React.useMemo(() => {
        const added = new Map(), removed = new Map();
        for (const {newStart,newCount,oldCount} of preview.hunks || []) {
          if (![newStart,newCount,oldCount].every(n=>Number.isSafeInteger(n) && n>=0) || newStart>preview.lines.length || (newCount && (!newStart || newStart+newCount-1>preview.lines.length))) continue;
          if (newCount) for (let line=newStart;line<newStart+newCount;line++) added.set(line,oldCount ? 'modified' : 'added');
          else if (oldCount) removed.set(newStart,oldCount);
        }
        return {added,removed};
      },[preview.hunks,preview.lines]);
      const visible=[];
      for(let index=start;index<end;index++) {
        const text=preview.lines[index], line=index+1;
        const ranges=filesMode?[]:line===target?(fullLineRanges(text,row).length?fullLineRanges(text,row):current.regex||current.wholeWord?[]:literalRanges(text,current.query,current.caseSensitive)):current.regex||current.wholeWord?[]:literalRanges(text,current.query,current.caseSensitive);
        const kind = changes.added.get(line), before = line === 1 ? changes.removed.get(0) : null, after = changes.removed.get(line);
        visible.push(h('div',{key:index,className:'deepsearch-dialog-context-line','data-current':line===target,'data-line':line,'data-git-change':kind,style:virtual?{position:'absolute',top:index*lineHeight,left:0,right:0}:undefined},
          h('span',{className:'deepsearch-dialog-line',title:kind === 'added' ? '新增行' : kind === 'modified' ? '修改行' : undefined},String(line),
            before && h('span',{className:'deepsearch-dialog-deleted before',title:'此行之前删除 '+before+' 行'},'−'+before),
            after && h('span',{className:'deepsearch-dialog-deleted after',title:'此行之后删除 '+after+' 行'},'−'+after)),h('span',{className:'deepsearch-dialog-code-text'},h(Mark,{text,ranges}))));
      }
      return h('div',{ref:viewport,className:'deepsearch-dialog-file-scroll',role:'region','aria-label':'完整文件内容',tabIndex:0,onScroll:event=>setScroll(event.currentTarget.scrollTop)},
        h('div',{className:'deepsearch-dialog-file-lines',style:{height:preview.lines.length*lineHeight,minWidth:'calc('+Math.min(longest,524288)+'ch + 76px)'}},...visible));
    }
    const fullPreviewCss = '.deepsearch-project-dialog .deepsearch-dialog-preview{overflow:hidden;display:flex;flex-direction:column;padding:8px 0 0;min-width:0}.deepsearch-dialog-preview-title{flex:none;padding:0 18px 6px}.deepsearch-dialog-file-scroll{flex:1;min-height:0;min-width:0;overflow:auto;overscroll-behavior:contain;font:12px/20px ui-monospace,monospace;tab-size:8;scroll-behavior:auto;overflow-anchor:none}.deepsearch-dialog-file-lines{position:relative;min-width:100%;width:max-content}.deepsearch-dialog-file-lines .deepsearch-dialog-context-line{display:flex;gap:12px;height:20px;line-height:20px;white-space:pre;min-width:100%;box-sizing:border-box;padding:0 18px}.deepsearch-dialog-file-lines .deepsearch-dialog-line{font:inherit;min-width:40px;flex:none;user-select:none}.deepsearch-dialog-code-text{white-space:pre;flex:none}.deepsearch-dialog-file-lines mark{padding:0}.deepsearch-dialog-preview-placeholder{padding:7px 18px}';
    const gitLineCss = '.deepsearch-dialog-file-lines .deepsearch-dialog-line{position:relative}.deepsearch-dialog-context-line[data-git-change=added]{box-shadow:inset 3px 0 #2da44e,inset 0 0 0 100vmax #2da44e20}.deepsearch-dialog-context-line[data-git-change=modified]{box-shadow:inset 3px 0 #388bfd,inset 0 0 0 100vmax #388bfd20}.deepsearch-dialog-deleted{position:absolute;left:0;color:#e24c55;font-size:9px;font-weight:bold;line-height:9px;border-bottom:1px solid;z-index:1}.deepsearch-dialog-deleted.before{top:0}.deepsearch-dialog-deleted.after{bottom:0}';
    const noticeCss = '.deepsearch-project-dialog>.deepsearch-dialog-notices{flex:none;margin-bottom:8px}.deepsearch-dialog-preview-fallback{overflow:auto;min-height:0;padding:0 18px 8px;overflow-wrap:anywhere}.deepsearch-dialog-preview-fallback pre{margin:8px 0 0;white-space:pre-wrap}';
    function changeScope(filterScope) {
      publish({filterScope});
      if (filterScope === 'project') edit({directory:'',exclude:''});
      else if (filterScope === 'directory') edit({exclude:''});
    }
    function changeMask(value) {publish({maskDraft:value}); if (state.maskEnabled) edit({include:value});}
    function toggleMask(enabled) {publish({maskEnabled:enabled});edit({include:enabled ? state.maskDraft : ''});}
    const unifiedCss = '.deepsearch-project-dialog{font-family:inherit;overflow:visible}.deepsearch-project-dialog .deepsearch-search{padding:12px 18px;gap:8px;flex-shrink:0}.deepsearch-project-dialog .deepsearch-search>input{font-size:17px}.deepsearch-dialog-options{padding:0;display:flex;gap:5px;align-items:center;flex-shrink:0}.deepsearch-dialog-options button,.deepsearch-dialog-scope button{border:1px solid var(--ds-line);border-radius:var(--dsw-radius-sm,8px);background:transparent;padding:4px 7px;font:inherit;font-size:11px;color:var(--ds-muted);cursor:pointer}.deepsearch-dialog-options button[aria-pressed=true],.deepsearch-dialog-scope button[aria-pressed=true]{background:var(--ds-hover);color:var(--ds-text);font-weight:600}.deepsearch-dialog-scope{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:0 18px 10px;flex-shrink:0;font-size:11px}.deepsearch-dialog-mask{display:flex;align-items:center;gap:5px;margin-left:auto;min-width:0}.deepsearch-dialog-mask input[type=text]{width:140px;min-width:60px}.deepsearch-dialog-filters{display:flex;flex-wrap:wrap;gap:8px;padding:0 18px 10px;flex-shrink:0}.deepsearch-dialog-filters label{display:flex;align-items:center;gap:6px;min-width:0;font-size:11px;color:var(--ds-muted);flex:1}.deepsearch-dialog-filters input,.deepsearch-dialog-mask input[type=text]{min-width:0;flex:1;background:transparent;color:var(--ds-text);border:1px solid var(--ds-line);border-radius:var(--dsw-radius-sm,8px);padding:5px 7px;outline-offset:1px;font-size:11px}.deepsearch-dialog-filters details{width:100%;font-size:11px;color:var(--ds-muted)}.deepsearch-dialog-filters summary{cursor:pointer;margin-bottom:5px}.deepsearch-project-dialog .deepsearch-caption{padding:8px 18px;gap:8px;flex-shrink:0}.deepsearch-dialog-root{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:65%;font-size:11px}.deepsearch-project-dialog .deepsearch-warning{max-height:64px;overflow:auto;flex-shrink:0;font-size:11px}.deepsearch-dialog-workspace{flex:1;min-height:0;display:grid;grid-template-rows:minmax(0,var(--ds-result-weight,62fr)) 8px minmax(0,var(--ds-preview-weight,38fr));overflow:hidden}.deepsearch-project-dialog .deepsearch-results{max-height:none;min-height:0;overflow:auto;flex:initial}.deepsearch-project-dialog .deepsearch-result{padding:7px 12px;gap:9px;align-items:center}.deepsearch-dialog-group{padding:7px 12px 4px;font-size:11px;font-weight:600;overflow-wrap:anywhere;color:var(--ds-muted);background:transparent}.deepsearch-project-dialog .deepsearch-snippet{font-size:12px;line-height:1.6;white-space:pre;overflow:hidden;text-overflow:ellipsis}.deepsearch-dialog-line{font-size:11px}.deepsearch-dialog-path{font-size:12px;overflow-wrap:anywhere}.deepsearch-dialog-splitter{cursor:row-resize;touch-action:none;border:0;background:transparent;position:relative;outline-offset:-2px}.deepsearch-dialog-splitter::after{content:"";position:absolute;pointer-events:none;left:50%;top:50%;transform:translate(-50%,-50%);width:48px;height:3px;border-radius:999px;corner-shape:round;background:var(--ds-text);opacity:.18;transition:opacity 120ms ease}.deepsearch-dialog-splitter:hover::after,.deepsearch-dialog-splitter:focus-visible::after{opacity:.42}.deepsearch-dialog-splitter[data-dragging=true]::after{opacity:.65}@media(prefers-reduced-motion:reduce){.deepsearch-dialog-splitter::after{transition:none}}.deepsearch-dialog-preview{padding:8px 18px;min-height:0;max-height:none;overflow:auto;background:transparent;flex-shrink:1;border-top:0}.deepsearch-dialog-preview-title{font-size:11px}.deepsearch-dialog-preview pre{font:12px/1.7 ui-monospace,monospace;margin:0;white-space:pre;overflow:auto}.deepsearch-dialog-size-reset{font:inherit;color:var(--ds-muted);border:0;background:transparent;cursor:pointer;padding:0 6px}.deepsearch-project-dialog .deepsearch-toolbar,.deepsearch-project-dialog .deepsearch-footer{flex-shrink:0}@media(max-width:560px){.deepsearch-project-dialog .deepsearch-search{flex-wrap:wrap}.deepsearch-dialog-mask{margin-left:0;width:100%}}';
    async function pinResults() {
      const current = scopeNow(), point = capture(), owner = epoch;
      const files = state.mode === 'files', rows = files ? state.result.files : search.rows();
      if (disposed || !state.visible || state.opening || !current.root || !rows.length || busy()) return;
      const editor = getEditor();
      const controller = openControl = new AbortController();
      publish({opening:true,error:''});
      try {
        if (!await editor?.revealOwned?.({sessionId:current.sessionId,root:current.root},controller.signal)) throw new Error('暂时无法打开右侧编辑器');
      } catch (failure) {
        if (valid(owner,current.sessionId,current.root,controller)) publish({opening:false,error:failure.message || '暂时无法打开右侧编辑器'});
        return;
      } finally {if (openControl === controller) openControl = undefined;}
      if (!valid(owner,current.sessionId,current.root,controller)) return;
      pinControl?.abort();
      returnPoint = point;
      pinned = {scope:point.scope,query:(files ? state : shared).query,rows,
        keyword:!files && !shared.regex ? shared.query : undefined,
        incomplete:!!(files ? state.result.truncated || state.result.coverage?.complete === false || state.result.coverage?.incomplete : shared.truncated || shared.coverage?.complete === false || shared.coverage?.incomplete)};
      showPinned = true; pinnedError = ''; close(false);
    }
    function matching(sessionId,root) {return !!root && shared.sessionId === sessionId && shared.root === root;}
    const editorSearchCss = '.deepsearch-editor-search-controls,.deepsearch-editor-pinned header{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px}.deepsearch-editor-search-controls button,.deepsearch-editor-pinned button{color:inherit;font:inherit;font-size:11px;border:1px solid color-mix(in srgb,currentColor 22%,transparent);border-radius:6px;padding:3px 7px;cursor:pointer;background:transparent}.deepsearch-editor-pinned li button{border:0;width:100%}.deepsearch-editor-search-controls button:hover,.deepsearch-editor-pinned button:hover{background:color-mix(in srgb,currentColor 9%,transparent)}';
    function Controls({sessionId,root}) {
      React.useSyncExternalStore(subscribe,snapshot,snapshot);
      if (!matching(sessionId,root) || returnPoint?.scope !== scope && pinned?.scope !== scope) return null;
      return h('div',{className:'deepsearch-editor-search-controls'},h('style',null,editorSearchCss),
        returnPoint?.scope === scope && h('button',{type:'button',onClick:returnToSearch},'返回搜索结果'),
        pinned?.scope === scope && h('button',{type:'button','aria-expanded':showPinned,onClick:()=>{showPinned = !showPinned; publish({});}},'固定搜索结果'));
    }
    async function openPinned(row, point) {
      const current = scopeNow(), {sessionId,root} = current;
      if (disposed || pinned !== point || point.scope !== scopeKey(current)) return;
      pinControl?.abort(); const controller = pinControl = new AbortController();
      const validPin = () => !disposed && pinned === point && point.scope === scopeKey(scopeNow()) && !controller.signal.aborted;
      pinnedError = ''; publish({});
      try {
        const value = await api(row.line ? 'project-resolve' : 'project-file-resolve',{sessionId,root,path:row.path,...(row.line ? {line:row.line} : {})},controller.signal);
        if (!validPin()) return;
        if (value.root !== root || typeof value.path !== 'string' || !value.path.startsWith('/') || !Number.isSafeInteger(value.line) || value.line < 1) throw new Error('文件定位接口返回异常');
        const editor = getEditor(); if (!editor?.openFile) throw new Error('独立编辑器暂不可用');
        await editor.openFile({sessionId,cwd:root},value.path,undefined,{line:value.line,relativePath:row.path,keyword:point.keyword,signal:controller.signal});
      } catch (failure) {if (validPin()) {pinnedError = failure.message || '无法打开文件'; publish({});}}
      finally {if (pinControl === controller) pinControl = undefined;}
    }
    function PinnedPanel({sessionId,root}) {
      React.useSyncExternalStore(subscribe,snapshot,snapshot);
      const git = gitUI.useSnapshot(sessionId,root,showPinned);
      const point = pinned;
      if (!matching(sessionId,root) || point?.scope !== scope || !showPinned) return null;
      return h('section',{className:'deepsearch-editor-pinned','aria-label':'固定搜索结果'},
        h('style',null,'.deepsearch-editor-pinned{flex:none;max-height:min(220px,32vh);overflow:auto;min-width:0}.deepsearch-editor-pinned header{position:sticky;top:0;background:var(--deepsearch-editor-bg,Canvas);z-index:1}.deepsearch-editor-pinned ol{margin:0;padding:0 10px 8px;list-style:none}.deepsearch-editor-pinned li button{max-width:100%;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;display:block;text-align:left}.deepsearch-editor-pinned strong{overflow-wrap:anywhere}' + gitUI.css),
        h('header',null,h('strong',null,(point.query || '项目文件')+' · '+point.rows.length+' 条' + (point.incomplete ? '（部分结果）' : '')),
          h('button',{type:'button',onClick:()=>{pinControl?.abort(); pinned = null; showPinned = false; pinnedError = ''; publish({});}},'取消固定')),
        pinnedError && h('div',{role:'alert'},pinnedError),
        h('ol',null,...point.rows.map((row,i)=>h('li',{key:i},h('button',{type:'button',title:row.path,onClick:()=>{void openPinned(row,point);}},row.path+(row.line ? ':'+row.line+' · '+(row.text || '') : ''),gitUI.badge(git.files.get(row.path)))))));
    }
    function Overlay() {
      const view = React.useSyncExternalStore(subscribe,snapshot,snapshot);
      const panel = React.useRef(null), input = React.useRef(null);
      const layout = dialogLayout?.useLayout(view.visible, view.mode === 'files' ? 'files' : 'content', {width:780,height:640,minWidth:360,minHeight:380,split:62});
      const current = shared, filesMode = view.mode === 'files';
      const result = filesMode ? view.result : current;
      const git = gitUI.useSnapshot(current.sessionId,current.root,view.visible);
      const rows = filesMode ? result.files : search.rows();
      const index = filesMode ? result.index : current.index;
      const disabled = !!(result.busy || view.opening || current.opening || view.composing || current.composing);
      React.useEffect(() => {
        panelNode = panel.current; inputNode = input.current;
        if (!view.visible) return;
        input.current?.focus();
        const outside = event => {if (panel.current && !panel.current.contains(event.target)) close();};
        const focus = event => {if (state.visible && !state.opening && panel.current && !panel.current.contains(event.target)) input.current?.focus();};
        global.document?.addEventListener('pointerdown',outside,true);
        global.document?.addEventListener('focusin',focus,true);
        return () => {
          global.document?.removeEventListener('pointerdown',outside,true);
          global.document?.removeEventListener('focusin',focus,true);
          if (panelNode === panel.current) {panelNode = null; inputNode = null;}
        };
      },[view.visible]);
      React.useEffect(() => {
        if (!view.visible) return;
        const list=panel.current?.querySelector('.deepsearch-results'), selected=index < 0 ? null : list?.querySelector('[data-result-index="'+index+'"]');
        if (list && restoreScroll !== null) {list.scrollTop = restoreScroll; restoreScroll = null; return;}
        if (!list || !selected) return;
        const viewport=list.getBoundingClientRect(), target=selected.getBoundingClientRect();
        if(target.top<viewport.top)list.scrollTop+=target.top-viewport.top;
        else if(target.bottom>viewport.bottom)list.scrollTop+=target.bottom-viewport.bottom;
      },[view.visible,index,rows.length]);
      if (!view.visible) return null;
      const fields = filesMode ? view : current;
      const onKeyDown = event => {
        if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229 || view.composing || current.composing) return;
        if (event.key === 'Escape') {event.preventDefault();event.stopPropagation();close();return;}
        if (event.key === 'Tab') {
          const nodes = Array.from(panel.current?.querySelectorAll('button:not(:disabled):not([tabindex="-1"]),input:not(:disabled),select:not(:disabled),summary,[tabindex="0"]') || []);
          const first = nodes[0], last = nodes[nodes.length - 1], active = global.document?.activeElement;
          if (event.shiftKey && (active === first || !nodes.includes(active))) {event.preventDefault();last?.focus();}
          else if (!event.shiftKey && (active === last || !nodes.includes(active))) {event.preventDefault();first?.focus();}
          return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (event.target !== input.current && event.target?.getAttribute('role') !== 'option') return;
          event.preventDefault();
          if (!disabled && rows.length) select(index < 0 ? (event.key === 'ArrowDown' ? 0 : rows.length - 1) : (index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
        } else if (event.key === 'Enter' && event.target === input.current) {event.preventDefault();if (!disabled) void openSelected();}
      };
      const field = (key,label,placeholder) => h('label',{key},label,h('input',{'aria-label':'项目搜索'+label+'文件',value:fields[key] || '',placeholder,onChange:event => {if(key === 'include') {publish({maskEnabled:!!event.target.value,maskDraft:event.target.value});} edit({[key]:event.target.value});}}));
      const filters = [view.filterScope !== 'project' && h('label',{key:'directory'},'目录',h('input',{'aria-label':'项目搜索目录',value:fields.directory || '',placeholder:'相对项目目录，例如 src',onChange:event=>edit({directory:event.target.value})})),
        h('details',{key:'advanced',open:view.advanced,onToggle:event=>{if(state.advanced!==event.currentTarget.open)publish({advanced:event.currentTarget.open});}},h('summary',null,'高级筛选'),
          h('div',{className:'deepsearch-dialog-filters'},view.filterScope === 'custom' && field('include','包含','*.kt, *.java'),field('exclude','排除','**/generated/**')))];
      let lastPath;
      const rendered = [];
      rows.forEach((row,rowIndex) => {
        if (!filesMode && row.path !== lastPath) {rendered.push(h('div',{key:'group-'+rowIndex,className:'deepsearch-dialog-group'},row.path,gitUI.badge(git.files.get(row.path))));lastPath=row.path;}
        rendered.push(h('button',{key:'row-'+rowIndex,type:'button',role:'option','aria-selected':index === rowIndex,'data-result-index':rowIndex,
          tabIndex:-1,disabled,className:'deepsearch-result',onClick:() => select(rowIndex),onDoubleClick:() => {void openSelected(rowIndex);},
          onKeyDown:event => {if (event.key === 'Enter' && !event.isComposing && !event.nativeEvent?.isComposing && event.keyCode !== 229 && !disabled) {event.preventDefault();void openSelected();}}},
          filesMode ? [h('span',{key:'path',className:'deepsearch-dialog-path'},h(Mark,{text:row.path,ranges:literalRanges(row.path,fields.query)})),h(React.Fragment,{key:'git'},gitUI.badge(git.files.get(row.path)))] : [h('span',{key:'line',className:'deepsearch-dialog-line'},String(row.line)),h('span',{key:'text',className:'deepsearch-snippet'},h(Mark,{text:row.text,ranges:row.ranges}))]));
      });
      const warnings = Array.isArray(result.warnings) ? result.warnings.map(warning => typeof warning === 'string' ? warning : warning?.message || '部分文件无法搜索') : [];
      if (result.truncated) warnings.unshift('结果已截断，未展示全部匹配。');
      if (result.coverage?.complete === false || result.coverage?.incomplete === true) warnings.push('搜索覆盖不完整；未找到匹配不代表项目中不存在。');
      const incomplete = result.truncated || result.coverage?.complete === false || result.coverage?.incomplete === true;
      const error = view.error || (!filesMode && current.error) || current.rootError;
      const preview = view.preview, previewRow = selectedRow();
      const hit = !filesMode && typeof previewRow?.text === "string" ? previewRow : null;
      return h('section',{className:'deepsearch-panel deepsearch-project-dialog',style:{...(appearanceStyle ? appearanceStyle(view.appearance || {}) : {}),...layout?.style},'data-appearance':view.appearance?.mode || 'solid',role:'dialog','aria-modal':true,'aria-label':filesMode ? 'DSH SuperTools 项目文件搜索' : 'DSH SuperTools 项目内容搜索',ref:panel,onKeyDown},
        h('style',null,baseCss + css + unifiedCss + fullPreviewCss + gitLineCss + noticeCss + gitUI.css),...(layout?.handles || []),
        h('div',{className:'deepsearch-search'},h('span',{'aria-hidden':true},'⌕'),h('input',{ref:input,'aria-label':filesMode ? '搜索项目文件名' : '搜索项目内容',value:fields.query || '',placeholder:filesMode ? '搜索项目文件名…' : '搜索项目内容…',onChange:event => edit({query:event.target.value}),onCompositionStart:() => edit({composing:true}),onCompositionEnd:event => edit({query:event.currentTarget.value,composing:false})}),!filesMode && h('div',{className:'deepsearch-dialog-options'},h('button',{type:'button','aria-label':'清空搜索',onClick:()=>{edit({query:''});input.current?.focus();}},'×'),...['caseSensitive','wholeWord','regex'].map((key,i)=>h('button',{key,type:'button','aria-pressed':!!current[key],'aria-label':['区分大小写','全词匹配','正则表达式'][i],onClick:()=>edit({[key]:!current[key]})},['Aa','全词','.*'][i]))),h('button',{className:'deepsearch-escape',type:'button',onClick:() => close(),'aria-label':'关闭项目搜索'},'esc')),
        view.launcher && h('div',{className:'deepsearch-toolbar'},h('div',{className:'deepsearch-tabs',role:'tablist','aria-label':'项目搜索类型'},...['files','content'].map(mode => h('button',{key:mode,type:'button',role:'tab','aria-selected':view.mode === mode,onClick:() => switchMode(mode)},mode === 'files' ? '文件' : '文本')))),
        h('div',{className:'deepsearch-dialog-scope',style:view.launcher ? {paddingTop:8} : undefined,role:'group','aria-label':'搜索范围'},...['project','directory','custom'].map((value,i)=>h('button',{key:value,type:'button','aria-pressed':view.filterScope===value,onClick:()=>changeScope(value)},['项目','目录','自定义范围'][i])),
          h('button',{type:'button','aria-pressed':!!fields.changedOnly,title:'仅搜索相对 HEAD 有已保存改动的文件',onClick:()=>edit({changedOnly:!fields.changedOnly})},'仅变更文件'),
          h('label',{className:'deepsearch-dialog-mask'},h('input',{type:'checkbox','aria-label':'启用文件掩码',checked:view.maskEnabled,onChange:event=>toggleMask(event.target.checked)}),'文件掩码',h('input',{type:'text','aria-label':'文件掩码',disabled:!view.maskEnabled,value:view.maskDraft,placeholder:'*.kt, *.java',onChange:event=>changeMask(event.target.value)}))),
        h('div',{className:'deepsearch-dialog-filters'},...filters),
        h('div',{className:'deepsearch-caption',role:'status','aria-live':'polite'},h('span',null,result.busy ? '搜索中…' : !current.sessionId ? '请先打开一个原生会话' : !current.root ? '正在读取项目目录…' : result.searched ? (filesMode ? rows.length + ' 个文件' : (current.matchCount || rows.length) + ' 处匹配') : filesMode ? '按文件路径搜索' : '输入关键词搜索项目内容'),h('span',{className:'deepsearch-dialog-root',title:current.root || ''},current.root || '')),
        (error || warnings.length > 0) && h('div',{className:'deepsearch-dialog-notices'},
          error && h('div',{className:'deepsearch-error',role:'alert'},error),
          warnings.length > 0 && h('div',{className:'deepsearch-warning',role:'status'},warnings.join(' '))),
        h('div',{className:'deepsearch-dialog-workspace',style:layout?.splitStyle},h('div',{className:'deepsearch-results',role:'listbox','aria-label':filesMode ? '文件搜索结果' : '内容搜索结果','aria-busy':!!result.busy},...rendered,
          !rows.length && h('div',{className:'deepsearch-empty'},h('strong',null,result.busy ? '正在搜索…' : result.searched ? (incomplete ? '搜索不完整，尚不能确认没有匹配' : '没有匹配结果') : filesMode ? '正在列出项目文件' : '搜索当前项目中的文本'))),
        h('div',{...layout?.separatorProps,className:'deepsearch-dialog-splitter','aria-label':'调整结果与预览大小'}),
        h('div',{className:'deepsearch-dialog-preview','aria-label':'文件预览'},h('div',{className:'deepsearch-dialog-preview-title'},preview ? preview.path + ' · 只读完整文件 · ' + preview.lines.length + ' 行' + (preview.gitUnavailable ? ' · Git 行标记不可用' : '') : view.previewError && hit ? '搜索命中片段（非全文）' : '只读完整文件'),
          preview ? h(FullFilePreview,{preview,current,filesMode,row:previewRow}) : view.previewError ?
            h('div',{className:'deepsearch-dialog-preview-fallback'},
              h('div',{role:'status'},'无法加载完整文件：'+view.previewError),
              hit && h('pre',null,h('span',{className:'deepsearch-dialog-line'},String(hit.line)+'  '),h(Mark,{text:hit.text,ranges:hit.ranges}))) : h('div',{className:'deepsearch-dialog-preview-placeholder'},view.previewBusy ? '正在读取完整文件…' : '单击结果以预览完整文件'))),
        h('div',{className:'deepsearch-footer'},h('span',null,view.opening || current.opening ? '正在打开独立编辑器…' : '↑ ↓ 或单击预览 · 双击 / Enter 打开 · Esc 关闭'),h('button',{type:'button',className:'deepsearch-dialog-size-reset',onClick:()=>layout?.reset(),'aria-label':'恢复默认弹窗尺寸'},'恢复尺寸'),h('button',{type:'button',disabled:disabled || !rows.length,onClick:pinResults},'固定到右侧')));
    }
    const offAppearance = options.appearanceStore?.subscribe(() => publish({appearance: options.appearanceStore.getSnapshot()}));
    const offSlot = ctx.slots.inject('shell.overlay',() => ctx.slots.register({name:'shell.overlay',id:'deepsearch-project-dialogs'},Overlay));
    function dispose() {
      if (disposed) return;
      pinControl?.abort(); returnPoint = pinned = null;
      close(); offSearch?.(); offAppearance?.(); offSlot?.(); disposed = true; listeners.clear(); panelNode = null; inputNode = null;
    }
    return {open,close,resetScope,dispose,Controls,PinnedPanel};
  }
  global.__DeepSearchProjectDialogs = {install};
})(window);
