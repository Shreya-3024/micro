// Optional: npm install --no-save --package-lock=false playwright-core
// MIRRO_TEST_URL=http://localhost:3001 CHROMIUM_PATH=/usr/bin/chromium node tests/browser-smoke.mjs
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base=process.env.MIRRO_TEST_URL||'http://localhost:3001';
const session=await fetch(base+'/api/eval/session',{method:'POST'}).then(r=>r.json());
assert.ok(session.board_id);
const path='/boards/'+session.board_id;
const url=role=>base+path+'#token='+session[role+'_token'];
const request=(method,data,role='owner',suffix='')=>fetch(base+'/api'+path+'/objects'+suffix,{method,headers:{Authorization:'Bearer '+session[role+'_token'],'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}).then(async r=>({status:r.status,body:await r.json()}));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const owner=await browser.newPage({viewport:{width:1280,height:800}});const editor=await browser.newPage({viewport:{width:1280,height:800}});const viewer=await browser.newPage({viewport:{width:1280,height:800}});
 const errors=[];for(const p of [owner,editor,viewer])p.on('pageerror',e=>errors.push(e.message));
 await Promise.all([owner.goto(url('owner')),editor.goto(url('editor')),viewer.goto(url('viewer'))]);
 await Promise.all([owner,editor,viewer].map(p=>p.getByText('Live',{exact:true}).waitFor({timeout:15000})));
 const r=await request('POST',{type:'sticky',x:260,y:140,w:180,h:140,text:'Created via REST'});
 assert.equal(r.status,201);const locator='[data-object-id="'+r.body.id+'"]';
 await Promise.all([owner,editor,viewer].map(p=>p.locator(locator).getByText('Created via REST').waitFor()));
 assert.equal(await viewer.getByRole('button',{name:'Sticky note (N)'}).isDisabled(),true);
 await editor.locator(locator).dblclick();
 await editor.locator(locator+' textarea').fill('Edited in browser');
 await editor.locator(locator+' textarea').press('Control+Enter');
 await owner.locator(locator).getByText('Edited in browser').waitFor();
 await viewer.locator(locator).getByText('Edited in browser').waitFor();
 await editor.getByRole('button',{name:'Undo (Ctrl+Z)'}).click();
 await owner.locator(locator).getByText('Created via REST').waitFor();
 await owner.getByRole('button',{name:'Sticky note (N)'}).click();
 await owner.mouse.click(700,340);
 await editor.getByText('New idea',{exact:true}).waitFor();
 await owner.getByRole('button',{name:'Comments',exact:true}).last().click();
 await owner.getByPlaceholder('Share your thoughts…').fill('Browser comment');
 await owner.getByRole('button',{name:'Post comment'}).click();
 await owner.getByText('Browser comment',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);
 console.log('Browser smoke passed: 3 independent browser contexts, REST-to-canvas, text edit, undo, note creation, viewer controls, comment');
 if(process.env.MIRRO_SCREENSHOT)await owner.screenshot({path:process.env.MIRRO_SCREENSHOT});
}finally{await browser.close();}
