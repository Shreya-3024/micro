import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import {WebsocketProvider} from 'y-websocket';
import WebSocket from 'ws';
import {plan} from '../src/server/ai';
import {applyOps,objects,list} from '../src/shared/board';
const base=process.env.MIRRO_TEST_URL;
test('real PostgreSQL async AI queue with mock provider; native operation sync and undo', {skip:!base||!process.env.DATABASE_URL,timeout:60000},async()=>{
 const {processNextJob}=await import('../src/server/jobs');const {pool}=await import('../src/server/db');
 const response=await fetch(base+'/api/eval/session',{method:'POST'});assert.ok(response.ok);const s=await response.json() as any;
 const b=base+'/api/boards/'+s.board_id;
 async function request(path:string,method='GET',data?:unknown){const r=await fetch(b+path,{method,headers:{Authorization:'Bearer '+s.owner_token,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});assert.ok(r.ok,await r.clone().text());return await r.json() as any;}
 async function waitFor(check:()=>boolean){for(let i=0;i<200;i++){if(check())return;await new Promise(r=>setTimeout(r,30));}throw Error('Convergence timeout');}
 const doc=new Y.Doc(),other=new Y.Doc(),origin={local:true};const undo=new Y.UndoManager(objects(doc),{trackedOrigins:new Set([origin]),captureTimeout:0});
 const connect=(d:Y.Doc,t:string)=>new WebsocketProvider(base!.replace(/^http/,'ws')+'/sync',s.board_id,d,{params:{token:t},WebSocketPolyfill:WebSocket as any,disableBc:true});
 const p=connect(doc,s.owner_token),q=connect(other,s.editor_token);
 try{
  await waitFor(()=>p.synced&&q.synced);
  const first=await request('/objects','POST',{type:'sticky',x:0,y:0,w:180,h:130,text:'Login issue'}),second=await request('/objects','POST',{type:'sticky',x:200,y:0,w:180,h:130,text:'Account issue'});
  await waitFor(()=>list(doc).length===2&&list(other).length===2);
  const cases=[{kind:'cluster_sticky_notes',selected:[first.id,second.id],raw:{themes:[{label:'Accounts',ids:[first.id,second.id]}]}},{kind:'text_to_diagram',prompt:'URL shortener',raw:{nodes:[{id:'a',label:'Client'},{id:'b',label:'API'}],edges:[{from:'a',to:'b'}]}},{kind:'summarize_board',raw:{overview:'Overview',themes:['Accounts'],decisions:[],actions:['Fix login'],questions:[]}}];
  for(const c of cases){
   const before=list(doc).length;const j=await request('/ai/jobs','POST',{kind:c.kind,selected:c.selected,prompt:c.prompt});const queued=await request('/ai/jobs/'+j.id);assert.equal(queued.status,'queued');
   const claimed=await processNextJob(async(kind,input,id)=>{assert.equal(kind,c.kind);return plan(kind,input,c.raw,id);});assert.ok(claimed);
   const completed=await request('/ai/jobs/'+j.id);assert.equal(completed.status,'completed');
   assert.equal(applyOps(doc,completed.result.ops,origin,j.id),true);
   await waitFor(()=>list(other).length===list(doc).length&&other.getMap('appliedJobs').has(j.id));
   assert.ok(list(other).length>before);undo.undo();await waitFor(()=>list(other).length===before);
   assert.equal(applyOps(doc,completed.result.ops,origin,j.id),false);
  }
 }finally{p.destroy();q.destroy();undo.destroy();doc.destroy();other.destroy();await pool.end();}
});
