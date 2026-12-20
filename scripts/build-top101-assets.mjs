import './test-top101-safety.mjs';
import { cpSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
const out = '.top101-public';
rmSync(out,{recursive:true,force:true});
mkdirSync(out,{recursive:true});
for (const file of readdirSync('.')) if (file.endsWith('.html')) cpSync(file,out+'/'+file);
for (const dir of ['assets','data']) cpSync(dir,out+'/'+dir,{recursive:true});
console.log('Prepared static assets; Worker code and tokens are not published as assets.');
