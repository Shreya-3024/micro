import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import {applyOps,list,objects,put,restore,canEdit,canComment,objectSchema} from '../src/shared/board';
import {plan} from '../src/server/ai';
const note={type:'sticky' as const,x:0,y:0,w:200,h:100,text:'Idea'};
test('ten concurrent clients converge and preserve independent fields',()=>{
 const root=new Y.Doc();root.transact(()=>put(root,'shared',note));const seed=Y.encodeStateAsUpdate(root);
 const clients=Array.from({length:10},()=>{const d=new Y.Doc();Y.applyUpdate(d,seed);return d;});
 clients.forEach((d,i)=>d.transact(()=>{put(d,'note-'+i,{...note,text:'Idea '+i});if(i===0)put(d,'shared',{x:42});if(i===1)put(d,'shared',{text:'Updated'});if(i===2)put(d,'shared',{y:100});}));
 for(const c of clients)Y.applyUpdate(root,Y.encodeStateAsUpdate(c));for(const c of clients){Y.applyUpdate(c,Y.encodeStateAsUpdate(root));assert.deepEqual(objects(c).toJSON(),objects(root).toJSON());}
 assert.equal(list(root).length,11);assert.equal(objects(root).get('shared')!.get('x'),42);assert.equal(objects(root).get('shared')!.get('text'),'Updated');
 clients.forEach(d=>d.destroy());root.destroy();
});
test('offline updates merge and conflicting writes converge',()=>{
 const a=new Y.Doc(),b=new Y.Doc();a.transact(()=>put(a,'n',note));Y.applyUpdate(b,Y.encodeStateAsUpdate(a));
 a.transact(()=>put(a,'n',{x:20,text:'A'}));b.transact(()=>put(b,'n',{y:30,text:'B'}));
 const ua=Y.encodeStateAsUpdate(a),ub=Y.encodeStateAsUpdate(b);Y.applyUpdate(a,ub);Y.applyUpdate(b,ua);
 assert.deepEqual(objects(a).toJSON(),objects(b).toJSON());assert.equal(list(a)[0].x,20);assert.equal(list(a)[0].y,30);a.destroy();b.destroy();
});
test('per-client undo leaves remote independent changes intact',()=>{
 const a=new Y.Doc(),b=new Y.Doc(),origin={local:true};
 a.transact(()=>put(a,'n',note));Y.applyUpdate(b,Y.encodeStateAsUpdate(a));const undo=new Y.UndoManager(objects(a),{trackedOrigins:new Set([origin])});
 a.transact(()=>put(a,'n',{x:50}),origin);b.transact(()=>put(b,'n',{text:'Remote'}));Y.applyUpdate(a,Y.encodeStateAsUpdate(b));undo.undo();
 assert.equal(list(a)[0].x,0);assert.equal(list(a)[0].text,'Remote');undo.redo();assert.equal(list(a)[0].x,50);undo.destroy();a.destroy();b.destroy();
});
test('restore creates new convergent edits, not old-state replay',()=>{
 const a=new Y.Doc(),b=new Y.Doc();a.transact(()=>put(a,'n',note));const old=list(a);a.transact(()=>{put(a,'n',{x:99});put(a,'another',note);});Y.applyUpdate(b,Y.encodeStateAsUpdate(a));restore(a,old);Y.applyUpdate(b,Y.encodeStateAsUpdate(a));assert.deepEqual(list(b),old);a.destroy();b.destroy();
});
test('AI diagram is native editable shapes and connector with single undo/redo',()=>{
 const doc=new Y.Doc(),origin={local:true};const undo=new Y.UndoManager(objects(doc),{trackedOrigins:new Set([origin])});
 const output=plan('text_to_diagram',{prompt:'URL shortener',objects:[],bounds:100},{nodes:[{id:'a',label:'Client'},{id:'b',label:'API'}],edges:[{from:'a',to:'b'}]},'job');
 assert.equal(output.ops.length,3);assert.equal(applyOps(doc,output.ops,origin,'job'),true);assert.equal(applyOps(doc,output.ops,origin,'job'),false);assert.equal(list(doc).length,3);undo.undo();assert.equal(list(doc).length,0);undo.redo();assert.equal(list(doc).length,3);undo.destroy();doc.destroy();
});
test('AI clustering preserves notes and skips stale moves',()=>{
 const doc=new Y.Doc();doc.transact(()=>{put(doc,'a',note);put(doc,'b',{...note,text:'Other'});});const result=plan('cluster_sticky_notes',{objects:list(doc),bounds:200,prompt:''},{themes:[{label:'Ideas',ids:['a','b']}]},'job');
 doc.transact(()=>put(doc,'a',{x:42}));applyOps(doc,result.ops,'ai','job');assert.equal(objects(doc).get('a')!.get('x'),42);assert.notEqual(objects(doc).get('b')!.get('x'),0);assert.equal(list(doc).length,3);doc.destroy();
});
test('AI summary produces editable text and action notes; invalid edges rejected',()=>{
 const r=plan('summarize_board',{objects:[],bounds:0,prompt:''},{overview:'Overview',themes:[],decisions:[],actions:['Ship MVP'],questions:[]},'s');assert.equal(r.ops.length,2);assert.equal(r.ops[1].fields.type,'sticky');
 assert.throws(()=>plan('text_to_diagram',{objects:[],bounds:0,prompt:''},{nodes:[{id:'a',label:'A'}],edges:[{from:'a',to:'missing'}]},'bad'));
});
test('role matrix and object input schema',()=>{assert.equal(canEdit('viewer'),false);assert.equal(canEdit('commenter'),false);assert.equal(canEdit('editor'),true);assert.equal(canComment('commenter'),true);assert.equal(canComment('viewer'),false);assert.equal(objectSchema.safeParse({...note,w:-5}).success,false);});
test('serialize and hydrate 2000 objects; report actual CRDT-only time',()=>{
 const a=new Y.Doc();a.transact(()=>{for(let i=0;i<2000;i++)put(a,'n'+i,{...note,x:i*5});});
 const encoded=Y.encodeStateAsUpdate(a);const start=performance.now(),b=new Y.Doc();Y.applyUpdate(b,encoded);assert.equal(list(b).length,2000);
 console.log('2,000-object in-memory hydrate+enumerate:',(performance.now()-start).toFixed(1),'ms; bytes:',encoded.length);a.destroy();b.destroy();
});
