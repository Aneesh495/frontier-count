import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../tools/subset-study.mjs',import.meta.url));
function invoke(...args) { return spawnSync(process.execPath,[entry,...args],{encoding:'utf8',timeout:10000}); }

test('subset study CLI detached canonical input and independent replay', () => {
  const dir=mkdtempSync(join(tmpdir(),'subset-study-'));
  try {
    const input=join(dir,'input.json'), proof=join(dir,'proof.json');
    writeFileSync(input,JSON.stringify({n:8,subsets:[[3,2,0],[1,3,4]],condition:[[0,1]],axes:[1]}));
    const first=invoke('make',input);
    assert.equal(first.status,0,first.stderr);
    assert.equal(first.stdout,invoke('make',input).stdout);
    writeFileSync(proof,first.stdout);
    const checked=invoke('verify',proof);
    assert.equal(checked.status,0,checked.stderr);
    assert.equal(JSON.parse(checked.stdout).status,'verified');
    const forged=JSON.parse(first.stdout); forged.total='0';
    writeFileSync(proof,JSON.stringify(forged));
    assert.equal(invoke('verify',proof).status,1);
    assert.equal(JSON.parse(invoke('verify',proof).stdout).status,'rejected');
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('subset study CLI rejects unrecognized input, malformed bytes, and nonregular files', () => {
  const dir=mkdtempSync(join(tmpdir(),'subset-study-'));
  try {
    const file=join(dir,'bad.json');
    writeFileSync(file,Buffer.from([0xff,0xfe]));
    assert.equal(invoke('make',file).status,1);
    writeFileSync(file,JSON.stringify({n:0,subsets:[[]],condition:[],axes:[],other:0}));
    assert.equal(invoke('make',file).status,1);
    const directory=join(dir,'not-file'); mkdirSync(directory);
    assert.equal(invoke('verify',directory).status,1);
    assert.equal(invoke('other',file).status,1);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
