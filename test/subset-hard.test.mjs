import assert from 'node:assert/strict';
import test from 'node:test';
import { makeSubsetCertificate } from '../src/subset-certificate.mjs';
import { verifySubsetCertificate } from '../src/subset-certificate-check.mjs';

function ids(begin,count) { return Array.from({length:count},(_,i)=>begin+i); }
function coefficients(n) {
  const row=[1n];
  for(let k=1;k<=n;k++) row.push(row[k-1]*BigInt(n-k+1)/BigInt(k));
  return row;
}

test('hard subset certificate: 1024 bits, exact 8353 joint coefficients and 97 conditioned values', () => {
  // 864 outside, 64 exclusive to each set, 32 shared. Closed form:
  // coefficient(a,b) = 2^864 sum_k C(32,k) C(64,a-k) C(64,b-k).
  const subsets=[[...ids(864,64),...ids(992,32)],[...ids(928,64),...ids(992,32)]];
  const {certificate} = makeSubsetCertificate(1024,subsets,[],[0,1]);
  const seen=new Map(certificate.rows.map(([s,v])=>[s.join(','),BigInt(v)]));
  const shared=coefficients(32), own=coefficients(64);
  let cells=0;
  const slice=new Map();
  for(let a=0;a<=96;a++) for(let b=0;b<=96;b++) {
    let expected=0n;
    for(let k=0;k<=32;k++)
      expected+=shared[k]*(own[a-k]??0n)*(own[b-k]??0n);
    expected <<=864n;
    assert.equal(seen.get([a,b].join(','))??0n,expected);
    if(expected) cells++;
    if(a===48&&expected) slice.set(String(b),expected);
  }
  assert.equal(cells,8353);
  assert.equal(certificate.total,String(2n**1024n));
  const verified=verifySubsetCertificate(certificate);
  assert.equal(verified.status,'verified');
  assert.equal(verified.work,674656);
  assert.deepEqual(verifySubsetCertificate(certificate,{maxWork:verified.work-1}),
    {status:'unknown',reason:'work',work:verified.work-1});
  const conditional=makeSubsetCertificate(1024,subsets,[[0,48]],[1]).certificate;
  assert.equal(slice.size,97);
  assert.deepEqual(new Map(conditional.rows.map(([s,v])=>[s.join(','),BigInt(v)])),slice);
  assert.equal(verifySubsetCertificate(conditional).status,'verified');
});
