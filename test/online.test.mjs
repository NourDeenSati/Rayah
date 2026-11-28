import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {handleApi} from '../worker/api.mjs';
const require=createRequire(import.meta.url),{openDatabase}=require('../worker/local-db.cjs');
const questions=[{id:'q1',title:'ما الخلق الذي يحبه الله؟',options:['الصدق','الكذب','الغيبة','السخرية'],correctIndex:0,duration:45,points:20,explanation:'الصدق من مكارم الأخلاق.',source:'',sourceUrl:''},{id:'q2',title:'ما تحية الإسلام؟',options:['السلام عليكم','صباح الخير','مرحباً','أهلاً'],correctIndex:0,duration:30,points:30,explanation:'السلام عليكم ورحمة الله وبركاته.',source:'',sourceUrl:''}];
function fixture(){const DB=openDatabase();return {DB,async call(path,method='GET',body,user=null,token=null,origin='https://raya.test'){const headers={};if(user)headers['oai-authenticated-user-id']=user;if(token)headers['X-Team-Token']=token;if(body!==undefined){headers['Content-Type']='application/json';headers.Origin=origin}const response=await handleApi(new Request('https://raya.test/api'+path,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{})}),{DB});return {status:response.status,...await response.json()}},close:()=>DB.close()}}
test('Only the signed-in creator can edit or control a room; public responses hide answers',async()=>{
 const f=fixture();try{
  assert.equal((await f.call('/rooms','POST',{title:'مجلس',questions})).status,401);
  assert.equal((await f.call('/rooms','POST',{title:'مجلس',questions},'owner',null,'https://other.test')).status,403);
  const {pin}=await f.call('/rooms','POST',{title:'مجلس العلم',questions},'owner');assert.match(pin,/^\d{6}$/);
  assert.equal((await f.call('/rooms/'+pin+'/host','GET',undefined,'other')).status,403);
  assert.equal((await f.call('/rooms/'+pin+'/action','POST',{action:'start'},'other')).status,403);
  assert.equal((await f.call('/rooms/'+pin+'/questions','PUT',{questions},'other')).status,403);
  assert.equal((await f.call('/rooms','GET',undefined,'other')).rooms.length,0);
  const view=await f.call('/rooms/'+pin);assert.equal(view.questions,undefined);assert.equal(view.answers,undefined);assert.equal(view.question,null);
  const invalid=structuredClone(questions);invalid[0].options[1]=invalid[0].options[0];assert.equal((await f.call('/rooms/'+pin+'/questions','PUT',{questions:invalid},'owner')).status,422);
  assert.equal((await f.call('/rooms/'+pin+'/questions','PUT',{questions},'owner')).status,200);
 }finally{f.close()}
});
test('Two teams complete a game with server scoring, deadlines, pause, reconnect, and no duplicate points',async()=>{
 const f=fixture();try{
  const {pin}=await f.call('/rooms','POST',{title:'مجلس الإخاء',capacity:2,questions},'owner'),path='/rooms/'+pin;
  assert.equal((await f.call(path+'/action','POST',{action:'start'},'owner')).status,422);
  const first=await f.call(path+'/join','POST',{name:'الإحسان'});assert.equal(first.status,201);
  assert.equal((await f.call(path+'/join','POST',{name:'الإحسان'})).status,409);
  const second=await f.call(path+'/join','POST',{name:'الأمانة'});assert.equal(second.status,201);
  assert.equal((await f.call(path+'/join','POST',{name:'الإخاء'})).status,409);
  assert.equal((await f.call(path+'/answer','POST',{questionId:'q1',selected:0},null,first.token)).status,409);
  let state=await f.call(path+'/action','POST',{action:'start'},'owner');assert.equal(state.phase,'question');
  assert.equal((await f.call(path+'/join','POST',{name:'فريق متأخر'})).status,409);
  const publicView=await f.call(path);assert.equal(publicView.question.correctIndex,undefined);assert.equal(publicView.question.explanation,undefined);assert.equal(publicView.questions,undefined);
  assert.equal((await f.call(path+'/answer','POST',{questionId:'q1',selected:0},null,'f'.repeat(64))).status,401);
  assert.equal((await f.call(path+'/answer','POST',{questionId:'q1',selected:0},null,first.token)).accepted,true);
  const duplicate=await f.call(path+'/answer','POST',{questionId:'q1',selected:2},null,first.token);assert.equal(duplicate.duplicate,true);assert.equal(duplicate.selected,0);
  await f.call(path+'/answer','POST',{questionId:'q1',selected:2},null,second.token);
  assert.equal((await f.call(path,'GET',undefined,null,first.token)).me.answer.selected,0);
  assert.equal((await f.call(path+'/action','POST',{action:'pause'},'owner')).phase,'paused');
  assert.equal((await f.call(path+'/answer','POST',{questionId:'q1',selected:1},null,second.token)).status,409);
  assert.equal((await f.call(path+'/action','POST',{action:'resume'},'owner')).phase,'question');
  state=await f.call(path+'/action','POST',{action:'close'},'owner');assert.equal(state.phase,'result');assert.deepEqual(state.teams.map(x=>x.score),[20,0]);
  assert.equal((await f.call(path+'/action','POST',{action:'close'},'owner')).status,409);
  assert.deepEqual((await f.call(path)).teams.map(x=>x.score),[20,0]);
  state=await f.call(path+'/action','POST',{action:'next'},'owner');assert.equal(state.index,1);
  assert.equal((await f.call(path+'/answer','POST',{questionId:'q1',selected:0},null,first.token)).status,409);
  await f.call(path+'/answer','POST',{questionId:'q2',selected:0},null,second.token);
  f.DB.sqlite.prepare('UPDATE rooms SET deadline=? WHERE pin=?').run(Date.now()-100,pin);
  assert.equal((await f.call(path+'/answer','POST',{questionId:'q2',selected:0},null,first.token)).status,409);
  state=await f.call(path);assert.equal(state.phase,'result');assert.deepEqual(state.teams.map(x=>x.score),[30,20]);assert.equal(state.question.correctIndex,0);
  state=await f.call(path+'/action','POST',{action:'next'},'owner');assert.equal(state.phase,'finished');
  assert.equal((await f.call(path+'/join','POST',{token:first.token})).teamId,first.teamId);
  assert.equal((await f.call(path,'GET',undefined,null,first.token)).me.id,first.teamId);
 }finally{f.close()}
});
test('Expired rooms stop joins and player submissions while preserving host results',async()=>{
 const f=fixture();try{const {pin}=await f.call('/rooms','POST',{title:'مجلس',questions},'owner');f.DB.sqlite.prepare('UPDATE rooms SET expires_at=? WHERE pin=?').run(Date.now()-1,pin);assert.equal((await f.call('/rooms/'+pin+'/join','POST',{name:'فريق'})).status,410);assert.equal((await f.call('/rooms/'+pin)).status,410);assert.equal((await f.call('/rooms/'+pin+'/host','GET',undefined,'owner')).status,200)}finally{f.close()}
});
