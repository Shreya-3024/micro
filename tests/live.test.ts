import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import {WebsocketProvider} from 'y-websocket';
import WebSocket from 'ws';
import {list,objects,put} from '../src/shared/board';
const base=process.env.MIRRO_TEST_URL;
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn:()=>boolean,timeout=12000){const end=Date.now()+timeout;while(!fn()){if(Date.now()>end)throw Error('Timed out waiting for convergence');await delay(50);}}
test('live API, roles, CRDT, offline, history, comments, mentions, persistence compaction', {skip:!base,timeout:120000},async()=>{
 const res=await fetch(base+'/api/eval/session',{method:'POST'});assert.ok(res.ok,'Enable ENABLE_EVAL_ENDPOINTS=true');const e=await res.json() as any;
 const b='/api/boards/'+e.board_id;
 async function req(path:string,role:string,method='GET',data?:unknown){const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+e[role+'_token'],'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})});return {status:r.status,body:await r.json() as any};}
 const make=(x=0)=>({type:'sticky',x,y:0,w:180,h:120,text:'Evaluation note'});
 const clients=Array.from({length:10},(_,i)=>{const doc=new Y.Doc();const provider=new WebsocketProvider(base!.replace(/^http/,'ws')+'/sync',e.board_id,doc,{params:{token:e[(i===0?'owner':'editor')+'_token']},WebSocketPolyfill:WebSocket as any,disableBc:true});return {doc,provider};});
 const readonlyDoc=new Y.Doc();const readonlyProvider=new WebsocketProvider(base!.replace(/^http/,'ws')+'/sync',e.board_id,readonlyDoc,{params:{token:e.viewer_token},WebSocketPolyfill:WebSocket as any,disableBc:true});
 try{
  await waitFor(()=>clients.every(c=>c.provider.synced)&&readonlyProvider.synced);
  const create=await req(b+'/objects','owner','POST',make());assert.equal(create.status,201);const id=create.body.id;await waitFor(()=>clients.every(c=>objects(c.doc).has(id)));
  assert.equal((await req(b+'/objects','viewer')).status,200);assert.equal((await req(b+'/objects','viewer','POST',make())).status,403);assert.equal((await req(b+'/objects/'+id,'commenter','PATCH',{x:99})).status,403);
  readonlyDoc.transact(()=>put(readonlyDoc,'forbidden',make() as any));await delay(250);assert.equal((await req(b+'/objects','owner')).body.objects.some((o:any)=>o.id==='forbidden'),false);
  await Promise.all(Array.from({length:20},(_,i)=>req(b+'/objects','editor','POST',make(i)).then(r=>assert.equal(r.status,201))));
  clients.forEach((c,i)=>c.doc.transact(()=>put(c.doc,'concurrent-'+i,{...make(i),type:'sticky'})));
  await waitFor(()=>clients.every(c=>list(c.doc).length===31));
  clients[0].provider.disconnect();clients[0].doc.transact(()=>put(clients[0].doc,id,{x:555}));clients[1].doc.transact(()=>put(clients[1].doc,id,{text:'Online change'}));clients[0].provider.connect();
  await waitFor(()=>clients.every(c=>objects(c.doc).get(id)?.get('x')===555&&objects(c.doc).get(id)?.get('text')==='Online change'));
  const version=await req(b+'/versions','owner','POST',{name:'Before move'});assert.equal(version.status,201);await req(b+'/objects/'+id,'owner','PATCH',{x:999});
  assert.equal((await req(b+'/versions/'+version.body.id+'/restore','editor','POST')).status,403);assert.equal((await req(b+'/versions/'+version.body.id+'/restore','owner','POST')).status,200);await waitFor(()=>clients.every(c=>objects(c.doc).get(id)?.get('x')===555));
  const memberList=(await req(b+'/members','owner')).body.members;const editor=memberList.find((m:any)=>m.role==='editor');const c=await req(b+'/comments','commenter','POST',{object_id:id,body:'Please check',mentions:[editor.id]});assert.equal(c.status,201);
  assert.equal((await req(b+'/comments','viewer','POST',{object_id:id,body:'No'})).status,403);assert.ok((await req('/api/notifications','editor')).body.notifications.some((n:any)=>n.object_id===id));assert.equal((await req(b+'/comments','editor','POST',{object_id:id,body:'Done',parent_id:c.body.id})).status,201);
  for(let i=0;i<105;i++)assert.equal((await req(b+'/objects/'+id,'editor','PATCH',{x:i})).status,200);
  await waitFor(()=>clients.every(c=>objects(c.doc).get(id)?.get('x')===104));assert.equal((await req(b+'/objects','viewer')).body.objects.length,31);
 }finally{for(const c of clients){c.provider.destroy();c.doc.destroy();}readonlyProvider.destroy();readonlyDoc.destroy();}
});
test('register, login, workspace creation, private board and share link permissions', {skip:!base,timeout:30000},async()=>{
 async function call(path:string,method='GET',token?:string,data?:unknown){const r=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(data?{body:JSON.stringify(data)}:{})});return {status:r.status,body:await r.json() as any};}
 const email=crypto.randomUUID()+'@example.invalid',pass='local-test-password';
 const a=await call('/auth/register','POST',undefined,{name:'Board owner',email,password:pass});assert.equal(a.status,201);
 const login=await call('/auth/login','POST',undefined,{email,password:pass});assert.equal(login.status,200);
 const denied=await call('/auth/login','POST',undefined,{email,password:'wrong'});assert.equal(denied.status,401);
 const b=await call('/auth/register','POST',undefined,{name:'Guest',email:crypto.randomUUID()+'@example.invalid',password:pass});assert.equal(b.status,201);
 const w=await call('/workspaces','POST',a.body.token,{name:'Test workspace'});assert.equal(w.status,201);
 const board=await call('/boards','POST',a.body.token,{name:'Test board',workspace_id:w.body.id});assert.equal(board.status,201);
 const path='/boards/'+board.body.id;
 assert.equal((await call(path,'GET',b.body.token)).status,403);
 const share=await call(path+'/share','POST',a.body.token,{role:'commenter'});assert.equal(share.status,200);
 assert.equal((await call('/share/'+share.body.code+'/join','POST',b.body.token)).status,200);
 assert.equal((await call(path,'GET',b.body.token)).body.board.role,'commenter');
 assert.equal((await call(path+'/share','POST',b.body.token,{role:'editor'})).status,403);
 assert.equal((await call(path+'/members/'+b.body.user.id,'PATCH',b.body.token,{role:'editor'})).status,403);
 assert.equal((await call(path+'/members/'+b.body.user.id,'PATCH',a.body.token,{role:'editor'})).status,200);
 assert.equal((await call(path,'GET',b.body.token)).body.board.role,'editor');
});
