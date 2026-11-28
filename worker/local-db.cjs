const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
function openDatabase(filename=':memory:'){
 const sqlite=new DatabaseSync(filename);sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
 sqlite.exec(fs.readFileSync(path.join(__dirname,'../drizzle/0000_online_rooms.sql'),'utf8').replace(/CREATE TABLE /g,'CREATE TABLE IF NOT EXISTS ').replace(/CREATE INDEX /g,'CREATE INDEX IF NOT EXISTS '));
 class Statement{
  constructor(sql,args=[]){this.sql=sql;this.args=args}
  bind(...args){return new Statement(this.sql,args)}
  async first(column){const row=sqlite.prepare(this.sql).get(...this.args);return row?(column?row[column]:{...row}):null}
  async all(){return {success:true,results:sqlite.prepare(this.sql).all(...this.args).map(x=>({...x}))}}
  async run(){const result=sqlite.prepare(this.sql).run(...this.args);return {success:true,meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}}}
 }
 return {prepare:sql=>new Statement(sql),async batch(statements){sqlite.exec('BEGIN IMMEDIATE');try{const result=[];for(const s of statements)result.push(await s.run());sqlite.exec('COMMIT');return result}catch(err){sqlite.exec('ROLLBACK');throw err}},close:()=>sqlite.close(),sqlite};
}
module.exports={openDatabase};
