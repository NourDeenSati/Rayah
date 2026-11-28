import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {handleApi} from '../worker/api.mjs';
const require=createRequire(import.meta.url),{openDatabase}=require('../worker/local-db.cjs');
const questions=Array.from({length:6},(_,i)=>({id:'q'+i,title:'سؤال '+(i+1),options:['الصدق','الكذب','الغيبة','السخرية'],correctIndex:0,duration:45,points:20,explanation:'الصدق من مكارم الأخلاق.',source:'',sourceUrl:''}));
const challenges=[1,2].map(i=>({id:'c'+i,title:'تعاون على البرّ '+i,description:'تعاونوا على كتابة ثلاثة أعمال نافعة.',rules:'لكل عمل صحيح عشر نقاط، مع الهدوء والتشاور.',tools:'ورقة وقلم لكل فريق',duration:180,points:30}));
function fixture(){const DB=openDatabase();return {DB,async call(path,method='GET',body,user=null,token=null){const headers={};if(user)headers['oai-authenticated-user-id']=user;if(token)headers['X-Team-Token']=token;if(body!==undefined){headers['Content-Type']='application/json';headers.Origin='https://raya.test'}const r=await handleApi(new Request('https://raya.test/api'+path,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{})}),{DB});return {status:r.status,...await r.json()}},close:()=>DB.close()}}
async function createGame(f){const r=await f.call('/rooms','POST',{title:'مجلس التحديات',questions,challenges,challengeInterval:3},'owner');assert.equal(r.status,201);const path='/rooms/'+r.pin,one=await f.call(path+'/join','POST',{name:'الإحسان'}),two=await f.call(path+'/join','POST',{name:'الأمانة'});return {pin:r.pin,path,one,two}}
test('Challenges require explanation, rules and tools, valid cadence and unique IDs; only owner can edit before start',async()=>{
 const f=fixture();try{const {path}=await createGame(f);
  for(const field of ['description','rules','tools']){const invalid=structuredClone(challenges);invalid[0][field]=' ';assert.equal((await f.call(path+'/challenges','PUT',{challenges:invalid,interval:3},'owner')).status,422)}
  assert.equal((await f.call(path+'/challenges','PUT',{challenges,interval:0},'owner')).status,422);
  assert.equal((await f.call(path+'/challenges','PUT',{challenges,interval:10},'owner')).status,422);
  const duplicate=structuredClone(challenges);duplicate[0].id='q0';assert.equal((await f.call(path+'/challenges','PUT',{challenges:duplicate,interval:3},'owner')).status,422);
  assert.equal((await f.call(path+'/challenges','PUT',{challenges,interval:3},'other')).status,403);
  assert.equal((await f.call(path+'/challenges','PUT',{challenges,interval:3})).status,401);
  const view=await f.call(path+'/host','GET',undefined,'owner');assert.equal((await f.call(path+'/challenges','PUT',{challenges,interval:3,version:view.version},'owner')).status,200);
  assert.equal((await f.call(path+'/challenges','PUT',{challenges,interval:3,version:view.version},'owner')).status,409);
  assert.equal((await f.call(path+'/challenges','PUT',{challenges:[],interval:3},'owner')).status,200);
  assert.equal((await f.call(path+'/host','GET',undefined,'owner')).challengeCount,0);
 }finally{f.close()}
});
test('Persisted shuffled challenges appear after each three questions and score once only by the host',async()=>{
 const f=fixture();try{const {pin,path,one,two}=await createGame(f);let state=await f.call(path+'/action','POST',{action:'start'},'owner');assert.equal(state.total,8);
  const stored=f.DB.sqlite.prepare('SELECT agenda_json FROM rooms WHERE pin=?').get(pin).agenda_json,agenda=JSON.parse(stored);
  assert.deepEqual(agenda.map(x=>x.kind),['question','question','question','challenge','question','question','question','challenge']);
  assert.deepEqual(agenda.filter(x=>x.kind==='challenge').map(x=>x.id).sort(),['c1','c2']);
  assert.equal((await f.call(path)).challenges,undefined);assert.equal((await f.call(path)).agenda,undefined);
  assert.equal((await f.call(path+'/challenges','PUT',{challenges:[],interval:3},'owner')).status,409);
  for(let i=0;i<3;i++){assert.equal(state.questionNumber,i+1);await f.call(path+'/answer','POST',{questionId:state.question.id,selected:0},null,one.token);await f.call(path+'/action','POST',{action:'close'},'owner');state=await f.call(path+'/action','POST',{action:'next'},'owner')}
  assert.equal(state.phase,'challenge');assert.equal(state.activity.kind,'challenge');assert.equal(state.activity.rules,challenges[0].rules);assert.equal(state.question,null);
  const id=state.activity.id;assert.equal((await f.call(path+'/answer','POST',{questionId:id,selected:0},null,one.token)).status,409);
  const scores=[{teamId:one.teamId,points:20},{teamId:two.teamId,points:30}];
  assert.equal((await f.call(path+'/challenge-results','POST',{activityId:id,scores})).status,401);
  assert.equal((await f.call(path+'/challenge-results','POST',{activityId:id,scores},'other')).status,403);
  assert.equal((await f.call(path+'/challenge-results','POST',{activityId:id,scores:scores.slice(0,1)},'owner')).status,422);
  assert.equal((await f.call(path+'/challenge-results','POST',{activityId:id,scores:[scores[0],scores[0]]},'owner')).status,422);
  for(const invalid of [-1,31,1.5])assert.equal((await f.call(path+'/challenge-results','POST',{activityId:id,scores:[{...scores[0],points:invalid},scores[1]]},'owner')).status,422);
  assert.equal((await f.call(path+'/challenge-results','POST',{activityId:'stale',scores},'owner')).status,409);
  state=await f.call(path+'/action','POST',{action:'pause'},'owner');assert.equal(state.phase,'paused');state=await f.call(path+'/action','POST',{action:'resume'},'owner');assert.equal(state.phase,'challenge');
  f.DB.sqlite.prepare('UPDATE rooms SET deadline=? WHERE pin=?').run(Date.now()-1,pin);
  state=await f.call(path);assert.equal(state.phase,'challenge-review');assert.equal(state.challengeScores,null);assert.deepEqual(state.teams.map(x=>x.score),[60,0]);
  assert.equal((await f.call(path+'/action','POST',{action:'next'},'owner')).status,409);
  assert.equal(f.DB.sqlite.prepare('SELECT agenda_json FROM rooms WHERE pin=?').get(pin).agenda_json,stored);
  const competing=[scores,[{teamId:one.teamId,points:0},{teamId:two.teamId,points:10}]];
  const writes=await Promise.all(competing.map(scores=>f.call(path+'/challenge-results','POST',{activityId:id,scores},'owner')));
  assert.deepEqual(writes.map(x=>x.status).sort(),[200,409]);state=await f.call(path);assert.equal(state.phase,'result');
  const accepted=writes.find(x=>x.status===200).challengeScores;assert.deepEqual(state.challengeScores,accepted);
  assert.equal(state.teams.find(x=>x.id===one.teamId).score,60+accepted.find(x=>x.teamId===one.teamId).points);
  assert.equal((await f.call(path+'/challenge-results','POST',{activityId:id,scores},'owner')).status,409);
  assert.equal(f.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM challenge_results WHERE room_pin=?').get(pin).n,1);
  state=await f.call(path+'/action','POST',{action:'next'},'owner');assert.equal(state.questionNumber,4);assert.equal(state.phase,'question');
  for(let i=0;i<3;i++){await f.call(path+'/action','POST',{action:'close'},'owner');state=await f.call(path+'/action','POST',{action:'next'},'owner')}
  assert.equal(state.phase,'challenge');assert.notEqual(state.activity.id,id);
  await f.call(path+'/action','POST',{action:'close'},'owner');assert.equal((await f.call(path)).phase,'challenge-review');
  state=await f.call(path+'/challenge-results','POST',{activityId:state.activity.id,scores:[{teamId:one.teamId,points:0},{teamId:two.teamId,points:0}]},'owner');assert.equal(state.phase,'result');
  state=await f.call(path+'/action','POST',{action:'next'},'owner');assert.equal(state.phase,'finished');
  assert.deepEqual(state.teams.map(t=>[t.id,t.score]),(await f.call(path)).teams.map(t=>[t.id,t.score]));
 }finally{f.close()}
});
test('A shorter final question group gets its challenge; legacy running rooms keep their original order',async()=>{
 const f=fixture();try{const {path,pin}=await createGame(f);await f.call(path+'/questions','PUT',{questions:questions.slice(0,4)},'owner');let state=await f.call(path+'/action','POST',{action:'start'},'owner');const agenda=JSON.parse(f.DB.sqlite.prepare('SELECT agenda_json FROM rooms WHERE pin=?').get(pin).agenda_json);assert.deepEqual(agenda.map(x=>x.kind),['question','question','question','challenge','question','challenge']);
  f.DB.sqlite.prepare("UPDATE rooms SET agenda_json=NULL,challenges_json='[]',current_index=1,phase='question',deadline=? WHERE pin=?").run(Date.now()+45000,pin);state=await f.call(path+'/host','GET',undefined,'owner');assert.equal(state.question.id,questions[1].id);assert.equal(state.challengeCount,0);assert.equal(state.total,4);
 }finally{f.close()}
});
