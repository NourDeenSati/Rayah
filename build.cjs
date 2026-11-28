const fs=require('node:fs');
const path=require('node:path');
const root=__dirname;
require('./generate-guide.cjs');
fs.writeFileSync(path.join(root,'dist/app.js'),['font-resources.js','icons.js','content.js','app.js'].map(file=>fs.readFileSync(path.join(root,'src',file),'utf8')).join('\n'));
fs.copyFileSync(path.join(root,'src/offline.html'),path.join(root,'dist/offline.html'));
fs.copyFileSync(path.join(root,'src/portal.html'),path.join(root,'dist/index.html'));
fs.writeFileSync(path.join(root,'dist/portal.js'),fs.readFileSync(path.join(root,'src/font-resources.js'),'utf8')+'\n'+fs.readFileSync(path.join(root,'src/portal.js'),'utf8'));
const defaults=require('./worker/defaults.cjs')();
const defaultsCode='const DEFAULT_QUESTIONS='+JSON.stringify(defaults)+';\n';
fs.writeFileSync(path.join(root,'worker/defaults.generated.mjs'),defaultsCode+'export {DEFAULT_QUESTIONS};\n');
const assets={};const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.ttf':'font/ttf','.txt':'text/plain; charset=utf-8'};
function collect(dir,prefix=''){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){if(['server','.openai'].includes(entry.name))continue;const relative=prefix+'/'+entry.name,full=path.join(dir,entry.name);if(entry.isDirectory())collect(full,relative);else{const binary=!['.html','.css','.js','.svg','.txt'].includes(path.extname(entry.name));assets[relative]={type:types[path.extname(entry.name)]||'application/octet-stream',binary,body:fs.readFileSync(full,binary?'base64':'utf8')}}}}
collect(path.join(root,'dist'));
fs.mkdirSync(path.join(root,'dist/server'),{recursive:true});fs.mkdirSync(path.join(root,'dist/.openai'),{recursive:true});
fs.copyFileSync(path.join(root,'.openai/hosting.json'),path.join(root,'dist/.openai/hosting.json'));
const api=fs.readFileSync(path.join(root,'worker/api.mjs'),'utf8').replace(/^import .*;\n/m,'').replace('export async function handleApi','async function handleApi');
fs.writeFileSync(path.join(root,'dist/server/index.js'),defaultsCode+api+'\nconst PUBLIC_ASSETS='+JSON.stringify(assets)+';\n'+fs.readFileSync(path.join(root,'worker/fetch-source.mjs'),'utf8'));
process.stdout.write('Raya offline assets, portal, and database Worker ready.\n');
