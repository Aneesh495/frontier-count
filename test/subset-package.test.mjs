import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const root=fileURLToPath(new URL('..',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
function run(command,args,cwd=root) {
  const result=spawnSync(command,args,{cwd,encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});
  assert.equal(result.status,0,result.stderr||String(result.error));
  return result.stdout;
}

test('subset package source manifest, relocated exact native tests, and byte-identical repack', {
  skip: process.platform !== 'linux' ? 'GNU tar release gate runs on Linux' : false
}, () => {
  const dir=mkdtempSync(join(tmpdir(),'subset-package-test-'));
  try {
    const a=join(dir,'first.tar'),b=join(dir,'second.tar'),c=join(dir,'relocated.tar');
    const receipt=JSON.parse(run(process.execPath,['tools/subset-package.mjs',a]));
    assert.deepEqual(receipt,JSON.parse(run(process.execPath,['tools/subset-package.mjs',b])));
    assert.deepEqual(readFileSync(a),readFileSync(b));
    assert.equal(receipt.sha256,sha(readFileSync(a)));
    const relocated=join(dir,'relocated'); mkdirSync(relocated);
    run('tar',['-xf',a,'-C',relocated]);
    const manifest=JSON.parse(readFileSync(join(relocated,'SOURCE-MANIFEST.json'),'utf8'));
    assert.equal(manifest.files.length,13);
    const names=run('tar',['-tf',a]).trim().split('\n').sort();
    assert.deepEqual(names,['SOURCE-MANIFEST.json',...manifest.files.map(x=>x.path)].sort());
    for(const record of manifest.files) {
      const bytes=readFileSync(join(relocated,record.path));
      assert.equal(bytes.length,record.bytes);
      assert.equal(sha(bytes),record.sha256);
    }
    const installed=manifest.files.filter(x=>x.path.startsWith('test/')).map(x=>x.path);
    run(process.execPath,['--test',...installed],relocated);
    assert.deepEqual(receipt,JSON.parse(run(process.execPath,['tools/subset-package.mjs',c],relocated)));
    assert.deepEqual(readFileSync(a),readFileSync(c));
    console.log('SUBSET-PACKAGE',JSON.stringify(receipt));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
