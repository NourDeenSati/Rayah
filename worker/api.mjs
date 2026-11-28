import {DEFAULT_QUESTIONS} from './defaults.generated.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(status,message)=>{const e=new Error(message);e.status=status;throw e};
const clean=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const userId=r=>r.headers.get('oai-authenticated-user-id');
const mustUser=r=>{const id=userId(r);if(!id)fail(401,'يرجى تسجيل الدخول لإنشاء المسابقة وإدارتها.');return id};
const hash=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const newToken=()=>{const bytes=crypto.getRandomValues(new Uint8Array(32));return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('')};
async function bodyOf(request){const declared=Number(request.headers.get('content-length')||0);if(declared>100000)fail(413,'الطلب أكبر من الحد المسموح.');const text=await request.text();if(text.length>100000)fail(413,'الطلب أكبر من الحد المسموح.');try{return JSON.parse(text)}catch{fail(400,'تعذّر قراءة البيانات.')}}
function checkQuestions(rows){if(!Array.isArray(rows)||rows.length<1||rows.length>40)fail(422,'يرجى إعداد سؤال واحد إلى أربعين سؤالاً.');const ids=new Set();return rows.map((q,i)=>{if(!q||typeof q.title!=='string'||!q.title.trim()||q.title.length>500||!Array.isArray(q.options)||q.options.length!==4||!q.options.every(x=>typeof x==='string'&&x.trim()&&x.length<=200)||new Set(q.options.map(x=>x.trim())).size!==4||!Number.isInteger(q.correctIndex)||q.correctIndex<0||q.correctIndex>3||!Number.isInteger(q.duration)||q.duration<10||q.duration>300||!Number.isInteger(q.points)||q.points<1||q.points>100)fail(422,`يرجى مراجعة السؤال ${i+1} والخيارات والوقت والنقاط.`);const id=clean(q.id,80)||crypto.randomUUID();if(ids.has(id))fail(422,'معرّفات الأسئلة مكررة.');ids.add(id);const sourceUrl=clean(q.sourceUrl,1000);if(sourceUrl&&!/^https?:\/\//i.test(sourceUrl))fail(422,'رابط المرجع غير صالح.');return {id,title:q.title.trim(),options:q.options.map(x=>x.trim()),correctIndex:q.correctIndex,duration:q.duration,points:q.points,explanation:clean(q.explanation,2000),source:clean(q.source,180),sourceUrl,round:clean(q.round,60)||'علم نافع'}})}
function checkChallenges(rows){
 if(!Array.isArray(rows)||rows.length>20)fail(422,'يمكن إعداد عشرين تحدّياً كحد أقصى.');
 const ids=new Set();return rows.map((c,i)=>{
  for(const [field,max] of [['title',200],['description',2000],['rules',2000],['tools',1000]])if(typeof c?.[field]!=='string'||!c[field].trim()||c[field].length>max)fail(422,`أكمل اسم التحدّي ${i+1} وشرحه وقواعده والأدوات المطلوبة. اكتب «لا توجد» إن لم يحتج أدوات.`);
  if(!Number.isInteger(c.duration)||c.duration<10||c.duration>1800||!Number.isInteger(c.points)||c.points<1||c.points>100)fail(422,`راجع وقت التحدّي ${i+1} ونقاطه.`);
  const id=clean(c.id,80)||crypto.randomUUID();if(ids.has(id))fail(422,'معرّفات التحديات مكررة.');ids.add(id);
  return {id,title:c.title.trim(),description:c.description.trim(),rules:c.rules.trim(),tools:c.tools.trim(),duration:c.duration,points:c.points};
 });
}
function checkInterval(value){if(!Number.isInteger(value)||value<1||value>10)fail(422,'تكرار التحدّي من سؤال واحد إلى عشرة أسئلة.');return value}
const questionsOf=r=>JSON.parse(r.questions_json);
const challengesOf=r=>JSON.parse(r.challenges_json||'[]');
const agendaOf=r=>r.agenda_json?JSON.parse(r.agenda_json):questionsOf(r).map(q=>({...q,kind:'question'}));
function planIssue(questions,challenges,interval){if(new Set([...questions,...challenges].map(x=>x.id)).size!==questions.length+challenges.length)return 'معرّفات الأسئلة والتحديات يجب أن تكون مختلفة.';if(challenges.length>Math.ceil(questions.length/interval))return 'عدد التحديات أكبر من الفواصل المتاحة. قلّل عددها أو عدد الأسئلة بين كل تحدّيين.';return null}
function makeAgenda(questions,challenges,interval){
 const issue=planIssue(questions,challenges,interval);if(issue)fail(422,issue);
 const shuffled=challenges.slice();for(let i=shuffled.length-1;i>0;i--){const j=crypto.getRandomValues(new Uint32Array(1))[0]%(i+1);[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]]}
 const agenda=[];let cursor=0;questions.forEach((q,i)=>{agenda.push({...q,kind:'question'});if(((i+1)%interval===0||i===questions.length-1)&&cursor<shuffled.length)agenda.push({...shuffled[cursor++],kind:'challenge'})});return agenda;
}
async function roomByPin(db,pin){if(!/^\d{6}$/.test(pin))fail(400,'رمز المسابقة مؤلف من ستة أرقام.');const room=await db.prepare('SELECT * FROM rooms WHERE pin = ?').bind(pin).first();if(!room)fail(404,'لم نجد هذه المسابقة. يرجى التأكد من الرمز.');return room}
function owner(request,room){if(mustUser(request)!==room.owner_id)fail(403,'إدارة هذه المسابقة متاحة لمنشئها فقط.')}
function notExpired(room){if(room.expires_at<Date.now())fail(410,'انتهت صلاحية الانضمام لهذه الجلسة. يمكن للمقدّم إنشاء جلسة جديدة.')}
async function authenticatedTeam(db,pin,token){if(typeof token!=='string'||token.length!==64)fail(401,'يرجى الانضمام باسم الفريق أولاً.');const team=await db.prepare('SELECT id,name FROM teams WHERE room_pin = ? AND token_hash = ?').bind(pin,await hash(token)).first();if(!team)fail(401,'تعذّر استعادة الفريق. يرجى إعادة الانضمام.');return team}
async function grade(db,room,automatic=false){
 const q=agendaOf(room)[room.current_index];if(!q||q.kind!=='question')fail(409,'نتائج التحدّي يعتمدها المضيف يدوياً.');
 const where=automatic?"phase = 'question' AND deadline <= ?":"phase IN ('question','paused')",args=[room.pin,room.version];if(automatic)args.push(Date.now());
 await db.batch([
  db.prepare(`UPDATE rooms SET phase='result',deadline=NULL,remaining=NULL,version=version+1 WHERE pin=? AND version=? AND ${where}`).bind(...args),
  db.prepare("UPDATE answers SET points=CASE WHEN selected=? THEN ? ELSE 0 END WHERE room_pin=? AND question_id=? AND EXISTS(SELECT 1 FROM rooms WHERE pin=? AND phase='result' AND current_index=? AND version=?)").bind(q.correctIndex,q.points,room.pin,q.id,room.pin,room.current_index,room.version+1)
 ]);return roomByPin(db,room.pin);
}
async function closeChallenge(db,room,automatic=false){
 const where=automatic?"phase='challenge' AND deadline<=?":"phase IN ('challenge','paused')",args=[room.pin,room.version];if(automatic)args.push(Date.now());
 await db.prepare(`UPDATE rooms SET phase='challenge-review',deadline=NULL,remaining=NULL,version=version+1 WHERE pin=? AND version=? AND ${where}`).bind(...args).run();return roomByPin(db,room.pin);
}
async function settle(db,room){if(room.deadline<=Date.now()){if(room.phase==='question')return grade(db,room,true);if(room.phase==='challenge')return closeChallenge(db,room,true)}return room}
async function snapshot(db,room,{host=false,teamId=null}={}){
 const agenda=agendaOf(room),q=agenda[room.current_index],graded=['result','finished'].includes(room.phase);
 const rows=(await db.prepare('SELECT t.id,t.name,t.joined_at,COALESCE(SUM(a.points),0) AS score FROM teams t LEFT JOIN answers a ON a.team_id=t.id AND a.room_pin=t.room_pin WHERE t.room_pin=? GROUP BY t.id,t.name,t.joined_at').bind(room.pin).all()).results;
 const results=(await db.prepare('SELECT challenge_id,scores_json FROM challenge_results WHERE room_pin=?').bind(room.pin).all()).results;
 const bonuses=new Map();for(const result of results)for(const score of JSON.parse(result.scores_json))bonuses.set(score.teamId,(bonuses.get(score.teamId)||0)+score.points);
 const answers=q?.kind==='question'?(await db.prepare('SELECT team_id,selected,submitted_at,points FROM answers WHERE room_pin=? AND question_id=?').bind(room.pin,q.id).all()).results:[];
 const activity=q?(q.kind==='challenge'?{...q}:{id:q.id,kind:'question',title:q.title,options:q.options,duration:q.duration,points:q.points,round:q.round,...(graded||host?{correctIndex:q.correctIndex,explanation:q.explanation,source:q.source,sourceUrl:q.sourceUrl}:{})}):null;
 const currentResult=q?.kind==='challenge'?results.find(x=>x.challenge_id===q.id):null;
 const challengeScores=currentResult&&graded?JSON.parse(currentResult.scores_json):null;
 const teams=rows.map(t=>({id:t.id,name:t.name,score:t.score+(bonuses.get(t.id)||0),answered:answers.some(a=>a.team_id===t.id)})).sort((a,b)=>b.score-a.score||rows.find(t=>t.id===a.id).joined_at-rows.find(t=>t.id===b.id).joined_at||a.id.localeCompare(b.id));
 const me=teamId?answers.find(a=>a.team_id===teamId):null,questions=questionsOf(room),challenges=challengesOf(room);
 return {pin:room.pin,title:room.title,phase:room.phase,index:room.current_index,total:room.phase==='lobby'?questions.length+challenges.length:agenda.length,questionCount:questions.length,challengeCount:challenges.length,questionNumber:agenda.slice(0,room.current_index+1).filter(x=>x.kind==='question').length,challengeNumber:agenda.slice(0,room.current_index+1).filter(x=>x.kind==='challenge').length,challengeInterval:room.challenge_interval||3,deadline:room.deadline,remaining:room.remaining,capacity:room.capacity,serverNow:Date.now(),version:room.version,expiresAt:room.expires_at,teams,answerCount:answers.length,activity,question:activity?.kind==='question'?activity:null,challengeScores,me:teamId?{id:teamId,answer:me?{selected:me.selected,...(graded?{points:me.points}:{})}:null}:null,...(host?{questions,challenges,answers,planIssue:planIssue(questions,challenges,room.challenge_interval||3)}:{})};
}
async function saveChallengeResults(db,room,body){
 const c=agendaOf(room)[room.current_index];
 if(c?.kind!=='challenge'||!['challenge','paused','challenge-review'].includes(room.phase)||body.activityId!==c.id)fail(409,'لا يوجد تحدٍّ حالي بانتظار اعتماد النتائج.');
 const teams=(await db.prepare('SELECT id FROM teams WHERE room_pin=?').bind(room.pin).all()).results,ids=new Set(teams.map(t=>t.id)),seen=new Set();
 if(!Array.isArray(body.scores)||body.scores.length!==teams.length)fail(422,'أدخل نتيجة لكل فريق، وصفر نقاط عند عدم الإنجاز.');
 const scores=body.scores.map(s=>{if(!ids.has(s?.teamId)||seen.has(s.teamId)||!Number.isInteger(s.points)||s.points<0||s.points>c.points)fail(422,`نقاط كل فريق عدد صحيح من صفر إلى ${c.points}، دون تكرار الفريق.`);seen.add(s.teamId);return {teamId:s.teamId,points:s.points}});
 const submissionId=crypto.randomUUID(),now=Date.now();
 const result=await db.batch([
  db.prepare("INSERT OR IGNORE INTO challenge_results(room_pin,challenge_id,scores_json,submission_id,submitted_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM rooms WHERE pin=? AND version=? AND current_index=? AND phase IN ('challenge','paused','challenge-review'))").bind(room.pin,c.id,JSON.stringify(scores),submissionId,now,room.pin,room.version,room.current_index),
  db.prepare("UPDATE rooms SET phase='result',deadline=NULL,remaining=NULL,version=version+1 WHERE pin=? AND version=? AND current_index=? AND EXISTS(SELECT 1 FROM challenge_results WHERE room_pin=? AND challenge_id=? AND submission_id=?)").bind(room.pin,room.version,room.current_index,room.pin,c.id,submissionId)
 ]);
 if(!result[0].meta.changes||!result[1].meta.changes)fail(409,'تغيّرت الفقرة أو اعتُمدت النتائج مسبقاً. يرجى تحديث المجلس.');
 return roomByPin(db,room.pin);
}
async function apiRoute(request,env){
 const u=new URL(request.url),db=env.DB;if(!db)fail(503,'الخدمة المتصلة غير متاحة هنا. يمكن استخدام الوضع الأوفلاين.');const path=u.pathname,method=request.method;
 if(path==='/api/me'&&method==='GET')return json({signedIn:!!userId(request)});
 if(path==='/api/rooms'&&method==='GET'){const rows=await db.prepare('SELECT pin,title,phase,current_index,capacity,created_at,expires_at FROM rooms WHERE owner_id=? ORDER BY created_at DESC LIMIT 50').bind(mustUser(request)).all();return json({rooms:rows.results,serverNow:Date.now()})}
 if(path==='/api/rooms'&&method==='POST'){
  const id=mustUser(request),b=await bodyOf(request),title=clean(b?.title,100);if(!title)fail(422,'يرجى كتابة اسم المسابقة.');const capacity=Number(b.capacity||4);if(!Number.isInteger(capacity)||capacity<2||capacity>20)fail(422,'عدد الفرق من اثنين إلى عشرين.');
  const count=await db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE owner_id=? AND created_at>?').bind(id,Date.now()-86400000).first();if(count.n>=20)fail(429,'بلغت حد إنشاء الجلسات اليوم. يرجى متابعة إحدى جلساتك الحالية.');
  const questions=checkQuestions(b.questions||DEFAULT_QUESTIONS),challenges=checkChallenges(b.challenges||[]),interval=checkInterval(b.challengeInterval??3),issue=planIssue(questions,challenges,interval);if(issue)fail(422,issue);const now=Date.now();
  for(let attempt=0;attempt<8;attempt++){const pin=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);const result=await db.prepare('INSERT OR IGNORE INTO rooms(pin,owner_id,title,questions_json,challenges_json,challenge_interval,capacity,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(pin,id,title,JSON.stringify(questions),JSON.stringify(challenges),interval,capacity,now,now+7*86400000).run();if(result.meta.changes)return json({pin},201)}fail(503,'تعذّر إنشاء الرمز. يرجى المحاولة مجدداً.');
 }
 const match=path.match(/^\/api\/rooms\/(\d{6})(?:\/(host|join|answer|action|questions|challenges|challenge-results|team))?$/);if(!match)fail(404,'المسار غير موجود.');const [,pin,operation]=match;let room=await roomByPin(db,pin);
 if(method==='GET'&&!operation){notExpired(room);room=await settle(db,room);const token=request.headers.get('X-Team-Token'),team=token?await authenticatedTeam(db,pin,token):null;return json(await snapshot(db,room,{teamId:team?.id||null}))}
 if(operation==='host'&&method==='GET'){owner(request,room);room=await settle(db,room);return json(await snapshot(db,room,{host:true}))}
 if(operation==='join'&&method==='POST'){
  notExpired(room);const b=await bodyOf(request);if(b.token){const team=await authenticatedTeam(db,pin,b.token);return json({teamId:team.id,name:team.name,pin})}if(room.phase!=='lobby')fail(409,'بدأ المجلس. يمكن استعادة فريق سبق انضمامه فقط.');const name=clean(b.name,40);if(!name||/[\u0000-\u001f]/.test(name))fail(422,'يرجى كتابة اسم مناسب للفريق.');
  const nameKey=name.normalize('NFKC').toLocaleLowerCase('ar'),token=newToken(),teamId=crypto.randomUUID(),now=Date.now();try{const result=await db.prepare("INSERT INTO teams(id,room_pin,name,name_key,token_hash,joined_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM rooms WHERE pin=? AND phase='lobby' AND expires_at>?) AND (SELECT COUNT(*) FROM teams WHERE room_pin=?) < (SELECT capacity FROM rooms WHERE pin=?)").bind(teamId,pin,name,nameKey,await hash(token),now,pin,now,pin,pin).run();if(!result.meta.changes)fail(409,'اكتمل عدد الفرق أو بدأت المسابقة.');return json({teamId,name,pin,token},201)}catch(e){if(/UNIQUE/i.test(String(e)))fail(409,'اسم الفريق مستخدم. اختر اسماً آخر أو استعد الفريق من جهازه الأصلي.');throw e}
 }
 if(operation==='answer'&&method==='POST'){
  notExpired(room);const team=await authenticatedTeam(db,pin,request.headers.get('X-Team-Token')),b=await bodyOf(request),q=agendaOf(room)[room.current_index];if(room.phase!=='question'||q?.kind!=='question'||b.questionId!==q.id||room.deadline<=Date.now())fail(409,'أُغلق هذا السؤال أو انتقل المجلس إلى فقرة أخرى.');if(!Number.isInteger(b.selected)||b.selected<0||b.selected>3)fail(422,'يرجى اختيار إجابة من الخيارات.');
  const result=await db.prepare("INSERT OR IGNORE INTO answers(room_pin,team_id,question_id,selected,submitted_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM rooms WHERE pin=? AND phase='question' AND current_index=? AND deadline>? AND expires_at>?)").bind(pin,team.id,q.id,b.selected,Date.now(),pin,room.current_index,Date.now(),Date.now()).run();if(!result.meta.changes){const previous=await db.prepare('SELECT selected FROM answers WHERE room_pin=? AND team_id=? AND question_id=?').bind(pin,team.id,q.id).first();if(previous)return json({accepted:true,selected:previous.selected,duplicate:true});fail(409,'انتهى وقت الإجابة.')}return json({accepted:true,selected:b.selected});
 }
 if(operation==='questions'&&method==='PUT'){
  owner(request,room);if(room.phase!=='lobby')fail(409,'تُراجع الأسئلة قبل بدء المسابقة.');const b=await bodyOf(request),questions=checkQuestions(b.questions);if(new Set([...questions,...challengesOf(room)].map(x=>x.id)).size!==questions.length+challengesOf(room).length)fail(422,'معرّفات الأسئلة والتحديات يجب أن تكون مختلفة.');
  const result=await db.prepare("UPDATE rooms SET questions_json=?,version=version+1 WHERE pin=? AND phase='lobby' AND version=?").bind(JSON.stringify(questions),pin,room.version).run();if(!result.meta.changes)fail(409,'تغيّرت المسابقة. يرجى تحديث الصفحة.');return json({saved:true});
 }
 if(operation==='challenges'&&method==='PUT'){
  owner(request,room);if(room.phase!=='lobby')fail(409,'تُجهّز التحديات قبل بدء المسابقة.');const b=await bodyOf(request),challenges=checkChallenges(b.challenges),interval=checkInterval(b.interval),issue=planIssue(questionsOf(room),challenges,interval);if(issue)fail(422,issue);if(b.version!==undefined&&b.version!==room.version)fail(409,'تغيّرت إعدادات المسابقة. أغلق المحرر وافتحه من جديد.');
  const result=await db.prepare("UPDATE rooms SET challenges_json=?,challenge_interval=?,version=version+1 WHERE pin=? AND phase='lobby' AND version=?").bind(JSON.stringify(challenges),interval,pin,room.version).run();if(!result.meta.changes)fail(409,'تغيّرت المسابقة. يرجى تحديث الصفحة.');return json({saved:true});
 }
 if(operation==='challenge-results'&&method==='POST'){owner(request,room);notExpired(room);room=await saveChallengeResults(db,room,await bodyOf(request));return json(await snapshot(db,room,{host:true}))}
 if(operation==='team'&&method==='DELETE'){owner(request,room);if(room.phase!=='lobby')fail(409,'تُضبط الفرق قبل بدء المسابقة.');const b=await bodyOf(request);await db.prepare("DELETE FROM teams WHERE id=? AND room_pin=? AND EXISTS(SELECT 1 FROM rooms WHERE pin=? AND phase='lobby')").bind(clean(b.teamId,100),pin,pin).run();return json({removed:true})}
 if(operation==='action'&&method==='POST'){
  owner(request,room);notExpired(room);room=await settle(db,room);const b=await bodyOf(request),act=b.action,agenda=agendaOf(room),now=Date.now(),current=agenda[room.current_index];
  if(act==='start'){
   if(room.phase!=='lobby')fail(409,'بدأت الجلسة بالفعل.');const count=await db.prepare('SELECT COUNT(*) AS n FROM teams WHERE room_pin=?').bind(pin).first();if(count.n<2)fail(422,'ينضم فريقان على الأقل قبل البداية.');const plan=makeAgenda(questionsOf(room),challengesOf(room),room.challenge_interval||3);
   await db.prepare("UPDATE rooms SET phase='question',current_index=0,agenda_json=?,deadline=?,remaining=NULL,version=version+1 WHERE pin=? AND phase='lobby' AND version=?").bind(JSON.stringify(plan),now+plan[0].duration*1000,pin,room.version).run();
  }else if(act==='pause'){
   if(!['question','challenge'].includes(room.phase))fail(409,'لا توجد فقرة جارية لإيقافها.');await db.prepare("UPDATE rooms SET phase='paused',remaining=?,deadline=NULL,version=version+1 WHERE pin=? AND phase IN ('question','challenge') AND version=?").bind(Math.max(0,room.deadline-now),pin,room.version).run();
  }else if(act==='resume'){
   if(room.phase!=='paused')fail(409,'المجلس غير متوقف.');await db.prepare("UPDATE rooms SET phase=?,deadline=?,remaining=NULL,version=version+1 WHERE pin=? AND phase='paused' AND version=?").bind(current.kind==='challenge'?'challenge':'question',now+Math.max(0,room.remaining),pin,room.version).run();
  }else if(act==='close'){
   if(current?.kind==='challenge'){if(!['challenge','paused'].includes(room.phase))fail(409,'التحدّي بانتظار اعتماد النتائج يدوياً.');room=await closeChallenge(db,room)}else{if(!['question','paused'].includes(room.phase))fail(409,'لا يوجد سؤال مفتوح للتقييم.');room=await grade(db,room)}
  }else if(act==='next'){
   if(room.phase!=='result')fail(409,current?.kind==='challenge'?'يرجى اعتماد نتائج جميع الفرق لهذا التحدّي أولاً.':'يرجى اعتماد نتيجة السؤال أولاً.');const next=room.current_index+1;
   if(next>=agenda.length)await db.prepare("UPDATE rooms SET phase='finished',deadline=NULL,remaining=NULL,version=version+1 WHERE pin=? AND phase='result' AND version=?").bind(pin,room.version).run();
   else await db.prepare("UPDATE rooms SET phase=?,current_index=?,deadline=?,remaining=NULL,version=version+1 WHERE pin=? AND phase='result' AND version=?").bind(agenda[next].kind==='challenge'?'challenge':'question',next,now+agenda[next].duration*1000,pin,room.version).run();
  }else fail(422,'الإجراء غير معروف.');
  room=await roomByPin(db,pin);return json(await snapshot(db,room,{host:true}));
 }
 fail(405,'الإجراء غير متاح على هذا المسار.');
}
export async function handleApi(request,env){try{if(!['GET','HEAD'].includes(request.method)){const origin=request.headers.get('Origin');if(origin&&origin!==new URL(request.url).origin)return json({error:'الطلب من مصدر غير مسموح.'},403);if(!request.headers.get('Content-Type')?.includes('application/json'))return json({error:'يرجى إرسال بيانات JSON.'},415)}return await apiRoute(request,env)}catch(e){const status=e.status||500;if(status===500)console.error('Raya API failure',e?.stack||String(e));return json({error:status===500?'تعذّر إتمام الطلب. يرجى المحاولة مجدداً.':e.message},status)}}
