import {randomBytes} from 'node:crypto';
import {SearchError} from './search-core.js?deepsearch=0.2.0';
// Owner-authenticated polling avoids assuming that host fetch forwards streaming bodies.
export function createProjectJobs(engine, {ttlMs=30000,maxJobs=8,maxActive=2}={}) {
  const jobs=new Map();let disposed=false;
  const error=(message,status=400,code='INVALID_REQUEST')=>new SearchError(message,status,code);
  const remove=job=>{clearTimeout(job.timer);job.controller.abort();jobs.delete(job.id);};
  const scope=input=>{if(!input||typeof input.sessionId!=='string'||typeof input.jobId!=='string'||!/^[a-f0-9]{48}$/.test(input.jobId)||Object.keys(input).some(x=>!['sessionId','jobId'].includes(x)))throw error('Invalid search job');};
  const view=job=>({jobId:job.id,done:job.done,...(job.result?{result:job.result}:{}),...(job.error?{error:job.error}:{})});
  async function owned(input,signal) {
    scope(input);signal?.throwIfAborted();const job=jobs.get(input.jobId);
    if(disposed||!job||job.sessionId!==input.sessionId)throw error('Search job expired',409,'SEARCH_JOB_EXPIRED');
    const {root}=await engine.info({sessionId:input.sessionId},signal);
    signal?.throwIfAborted();
    if(disposed||jobs.get(job.id)!==job)throw error('Search job expired',409,'SEARCH_JOB_EXPIRED');
    if(root!==job.root){remove(job);throw error('Project root changed',409,'ROOT_CHANGED');}
    return job;
  }
  return {
    async start(input,signal) {
      if(disposed)throw error('Search service disposed',503,'DISPOSED');
      const {root}=await engine.info({sessionId:input?.sessionId},signal);signal?.throwIfAborted();
      if(disposed)throw error('Search service disposed',503,'DISPOSED');
      // One current job per session; stale client requests can never cancel another token.
      for(const old of jobs.values())if(old.sessionId===input.sessionId)remove(old);
      if([...jobs.values()].filter(x=>!x.done).length>=maxActive)throw error('Too many searches',429,'BUSY');
      while(jobs.size>=maxJobs){const oldest=[...jobs.values()].find(x=>x.done);if(!oldest)throw error('Too many searches',429,'BUSY');remove(oldest);}
      const job={id:randomBytes(24).toString('hex'),sessionId:input.sessionId,root,controller:new AbortController(),done:false};
      jobs.set(job.id,job);job.timer=setTimeout(()=>remove(job),ttlMs);job.timer.unref?.();
      Promise.resolve().then(()=>engine.search(input,job.controller.signal,result=>{
        if(!job.controller.signal.aborted&&!job.done&&jobs.get(job.id)===job)job.result=result;
      })).then(result=>{
        if(!job.controller.signal.aborted&&jobs.get(job.id)===job){job.result=result;job.done=true;}
      },failure=>{
        if(!job.controller.signal.aborted&&jobs.get(job.id)===job){job.error={message:failure instanceof SearchError?failure.message:'Project search unavailable',status:failure instanceof SearchError?failure.status:503,code:failure instanceof SearchError?failure.code:'SERVICE_UNAVAILABLE'};job.done=true;}
      });
      return view(job);
    },
    async poll(input,signal){return view(await owned(input,signal));},
    async cancel(input,signal){scope(input);signal?.throwIfAborted();const job=jobs.get(input.jobId);if(job&&job.sessionId===input.sessionId)remove(job);return {cancelled:true};},
    dispose(){disposed=true;for(const job of jobs.values())remove(job);},
  };
}
