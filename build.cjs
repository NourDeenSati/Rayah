const fs=require('node:fs');
const path=require('node:path');
const root=__dirname;
fs.writeFileSync(path.join(root,'dist/app.js'),fs.readFileSync(path.join(root,'src/font-resources.js'),'utf8')+'\n'+fs.readFileSync(path.join(root,'src/app.js'),'utf8'));
process.stdout.write('Raya application bundle ready.\n');
