const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
function openDatabase(filename=':memory:'){
 const sqlite=new DatabaseSync(filename);sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
 sqlite.exec('CREATE TABLE IF NOT EXISTS _raya_local_migrations (name TEXT PRIMARY KEY)');
 const journal=JSON.parse(fs.readFileSync(path.join(__dirname,'../drizzle/meta/_journal.json'),'utf8'));
 for(const entry of journal.entries){
  if(sqlite.prepare('SELECT name FROM _raya_local_migrations WHERE name=?').get(entry.tag))continue;
  const legacy=entry.idx===0&&sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rooms'").get();
  sqlite.exec('BEGIN');try{if(!legacy)sqlite.exec(fs.readFileSync(path.join(__dirname,'../drizzle',entry.tag+'.sql'),'utf8'));sqlite.prepare('INSERT INTO _raya_local_migrations(name) VALUES(?)').run(entry.tag);sqlite.exec('COMMIT')}catch(err){sqlite.exec('ROLLBACK');throw err}
 }
 let pending=Promise.resolve();
 class Statement{
  constructor(sql,args=[]){this.sql=sql;this.args=args}
  bind(...args){return new Statement(this.sql,args)}
  async first(column){const row=sqlite.prepare(this.sql).get(...this.args);return row?(column?row[column]:{...row}):null}
  async all(){return {success:true,results:sqlite.prepare(this.sql).all(...this.args).map(x=>({...x}))}}
  async run(){const result=sqlite.prepare(this.sql).run(...this.args);return {success:true,meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}}}
 }
 return {prepare:sql=>new Statement(sql),batch(statements){const task=pending.then(async()=>{sqlite.exec('BEGIN IMMEDIATE');try{const result=[];for(const s of statements)result.push(await s.run());sqlite.exec('COMMIT');return result}catch(err){sqlite.exec('ROLLBACK');throw err}});pending=task.catch(()=>{});return task},close:()=>sqlite.close(),sqlite};
}
module.exports={openDatabase};
