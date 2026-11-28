const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {openDatabase}=require('./worker/local-db.cjs');
(async()=>{
 const worker=(await import('./dist/server/index.js')).default;
 fs.mkdirSync(path.join(__dirname,'.raya-local'),{recursive:true});
 const DB=openDatabase(path.join(__dirname,'.raya-local/raya.sqlite'));
 const port=Number(process.env.RAYA_PORT||4173),origin='http://127.0.0.1:'+port;
 const server=http.createServer(async(req,res)=>{try{
  const url=new URL(req.url,origin);
  if(url.pathname==='/signin-with-chatgpt'){
   const target=url.searchParams.get('return_to')||'/';
   res.writeHead(302,{'Set-Cookie':'raya_dev=presenter; HttpOnly; SameSite=Lax; Path=/','Location':target.startsWith('/')&&!target.startsWith('//')?target:'/'});res.end();return;
  }
  const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>100000){res.writeHead(413);res.end();return}chunks.push(chunk)}
  const headers=new Headers(req.headers);headers.delete('oai-authenticated-user-id');
  if(/(?:^|;\s*)raya_dev=presenter(?:;|$)/.test(req.headers.cookie||''))headers.set('oai-authenticated-user-id','local-presenter');
  const body=Buffer.concat(chunks),request=new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body}:{} )});
  const response=await worker.fetch(request,{DB},{});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(err){process.stderr.write(String(err)+'\n');res.writeHead(500);res.end('Local preview error')}});
 server.listen(port,'127.0.0.1',()=>process.stdout.write('Raya preview: '+origin+'\nLocal sign-in is a preview fixture only.\n'));
 process.on('SIGINT',()=>server.close(()=>{DB.close();process.exit()}));
})();
