// Reproducible, source-only educational study archive. No network or game runtime.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, chmodSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root=fileURLToPath(new URL('..',import.meta.url));
const paths=[
  'LICENSE','docs/subset-distribution.md',
  'src/subset-distribution.mjs','src/subset-projection.mjs','src/subset-moments.mjs',
  'src/subset-certificate.mjs','src/subset-certificate-check.mjs',
  'tools/subset-study.mjs','tools/subset-package.mjs',
  'test/subset-distribution.test.mjs','test/subset-projection.test.mjs','test/subset-moments.test.mjs',
  'test/subset-certificate.test.mjs','test/subset-study-cli.test.mjs',
  'test/subset-hard.test.mjs'
].sort();
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const [out,...rest]=process.argv.slice(2);
if(!out||rest.length) {
  console.error('usage: node tools/subset-package.mjs OUTPUT.tar');
  process.exitCode=1;
} else {
  const stage=mkdtempSync(join(tmpdir(),'subset-package-'));
  try {
    const records=[];
    for(const path of paths) {
      const bytes=readFileSync(join(root,path));
      const target=join(stage,path);
      mkdirSync(dirname(target),{recursive:true});
      writeFileSync(target,bytes,{mode:0o644});
      chmodSync(target,0o644);
      records.push({path,bytes:bytes.length,sha256:sha(bytes)});
    }
    const manifest=JSON.stringify({version:1,files:records},null,2)+'\n';
    writeFileSync(join(stage,'SOURCE-MANIFEST.json'),manifest,{mode:0o644});
    chmodSync(join(stage,'SOURCE-MANIFEST.json'),0o644);
    const tar=spawnSync('tar',['--format=ustar','--sort=name','--mtime=@0',
      '--owner=0','--group=0','--numeric-owner','--no-recursion','-C',stage,
      '-cf','-',...['SOURCE-MANIFEST.json',...paths].sort()],{maxBuffer:10*1024*1024});
    if(tar.status!==0) throw new Error('GNU tar archive failed: '+String(tar.stderr));
    writeFileSync(resolve(out),tar.stdout,{flag:'wx'});
    console.log(JSON.stringify({files:records.length,bytes:tar.stdout.length,sha256:sha(tar.stdout)}));
  } finally { rmSync(stage,{recursive:true,force:true}); }
}
