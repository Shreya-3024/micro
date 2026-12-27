import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import {WebSocket,WebSocketServer} from 'ws';
import type {Server} from 'node:http';
import {pool,tx} from './db';
import {verify,roleFor} from './auth';
import {canEdit} from '../shared/board';
type Room={doc:Y.Doc;awareness:awarenessProtocol.Awareness;clients:Set<WebSocket>;pending:Promise<void>;count:number;failure:unknown};
const rooms=new Map<string,Promise<Room>>();
const send=(ws:WebSocket,data:Uint8Array)=>{if(ws.readyState===WebSocket.OPEN)ws.send(data);};
const message=(kind:number,body:(e:enc.Encoder)=>void)=>{const e=enc.createEncoder();enc.writeVarUint(e,kind);body(e);return enc.toUint8Array(e);};
export function roomFor(id:string):Promise<Room>{
 const cached=rooms.get(id);if(cached)return cached;
 const load=(async()=>{
  const doc=new Y.Doc();const snapshot=(await pool.query('SELECT data,through_seq FROM board_snapshots WHERE board_id=$1',[id])).rows[0];
  if(snapshot)Y.applyUpdate(doc,snapshot.data);
  const updates=(await pool.query('SELECT data FROM board_updates WHERE board_id=$1 AND seq>$2 ORDER BY seq',[id,snapshot?.through_seq??0])).rows;
  for(const row of updates)Y.applyUpdate(doc,row.data);
  const awareness=new awarenessProtocol.Awareness(doc);awareness.setLocalState(null);
  const r:Room={doc,awareness,clients:new Set(),pending:Promise.resolve(),count:updates.length,failure:null};
  doc.on('update',(update:Uint8Array,origin:unknown)=>{
   const packet=message(0,e=>sync.writeUpdate(e,update));for(const ws of r.clients)if(ws!==origin)send(ws,packet);
   const bytes=Buffer.from(update);const compact=++r.count>=100;
   const full=compact?Buffer.from(Y.encodeStateAsUpdate(doc)):null;if(compact)r.count=0;
   r.pending=r.pending.then(async()=>{if(r.failure)throw r.failure;
    await tx(async c=>{const seq=(await c.query('INSERT INTO board_updates(board_id,data) VALUES($1,$2) RETURNING seq',[id,bytes])).rows[0].seq;
     if(full){await c.query('INSERT INTO board_snapshots(board_id,data,through_seq) VALUES($1,$2,$3) ON CONFLICT(board_id) DO UPDATE SET data=EXCLUDED.data,through_seq=EXCLUDED.through_seq',[id,full,seq]);await c.query('DELETE FROM board_updates WHERE board_id=$1 AND seq<=$2',[id,seq]);}
    });
   }).catch(e=>{r.failure=e;console.error('Board persistence failed',id,e);for(const ws of r.clients)ws.close(1011,'Persistence failed');});
  });
  awareness.on('update',({added,updated,removed}:{added:number[];updated:number[];removed:number[]},origin:unknown)=>{
   const packet=message(1,e=>enc.writeVarUint8Array(e,awarenessProtocol.encodeAwarenessUpdate(awareness,[...added,...updated,...removed])));
   for(const ws of r.clients)if(ws!==origin)send(ws,packet);
  });
  return r;
 })();rooms.set(id,load);load.catch(()=>rooms.delete(id));return load;
}
export async function flush(r:Room){await r.pending;if(r.failure)throw r.failure;}
export function attachSync(server:Server){
 const wss=new WebSocketServer({noServer:true,maxPayload:16*1024*1024});
 server.on('upgrade',async(req,socket,head)=>{
  try{const u=new URL(req.url!,'http://localhost');const match=u.pathname.match(/^\/sync\/([0-9a-f-]{36})$/i);if(!match)throw Error();
   const user=verify(u.searchParams.get('token')||'');const board=match[1];const role=await roleFor(board,user.id);if(!role)throw Error();
   const r=await roomFor(board);if(r.failure)throw Error();wss.handleUpgrade(req,socket,head,ws=>{
    r.clients.add(ws);const controlled=new Set<number>();let chain=Promise.resolve();
    const observe=({added,updated,removed}:{added:number[];updated:number[];removed:number[]},origin:unknown)=>{if(origin===ws){for(const n of [...added,...updated])controlled.add(n);for(const n of removed)controlled.delete(n);}};
    r.awareness.on('update',observe);
    ws.on('message',raw=>{chain=chain.then(async()=>{
      const current=await roleFor(board,user.id);if(!current){ws.close(1008);return;}
      const d=dec.createDecoder(new Uint8Array(raw as Buffer));const kind=dec.readVarUint(d);
      if(kind===0){const subtype=dec.readVarUint(d);
       if(subtype===sync.messageYjsSyncStep1){const vector=dec.readVarUint8Array(d);send(ws,message(0,e=>{enc.writeVarUint(e,sync.messageYjsSyncStep2);enc.writeVarUint8Array(e,Y.encodeStateAsUpdate(r.doc,vector));}));}
       else if((subtype===sync.messageYjsSyncStep2||subtype===sync.messageYjsUpdate)&&canEdit(current)){Y.applyUpdate(r.doc,dec.readVarUint8Array(d),ws);}
      }else if(kind===1){awarenessProtocol.applyAwarenessUpdate(r.awareness,dec.readVarUint8Array(d),ws);}
      else if(kind===3)send(ws,message(1,e=>enc.writeVarUint8Array(e,awarenessProtocol.encodeAwarenessUpdate(r.awareness,Array.from(r.awareness.getStates().keys())))));
    }).catch(()=>ws.close(1008,'Invalid message'));});
    ws.on('close',()=>{r.clients.delete(ws);r.awareness.off('update',observe);awarenessProtocol.removeAwarenessStates(r.awareness,[...controlled],null);});
    ws.on('error',()=>ws.close());send(ws,message(0,e=>sync.writeSyncStep1(e,r.doc)));
    send(ws,message(1,e=>enc.writeVarUint8Array(e,awarenessProtocol.encodeAwarenessUpdate(r.awareness,Array.from(r.awareness.getStates().keys())))));
   });
  }catch{socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');socket.destroy();}
 });
}
