const fs=require('node:fs');
const path=require('node:path');
const root=__dirname;
require('./generate-guide.cjs');
fs.writeFileSync(path.join(root,'dist/app.js'),['font-resources.js','icons.js','content.js','app.js'].map(file=>fs.readFileSync(path.join(root,'src',file),'utf8')).join('\n'));
process.stdout.write('Raya application bundle ready.\n');
