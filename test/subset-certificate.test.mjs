import assert from 'node:assert/strict';
import test from 'node:test';
import { makeSubsetCertificate } from '../src/subset-certificate.mjs';
import { verifySubsetCertificate } from '../src/subset-certificate-check.mjs';

test('subset certificate independent recurrence replays 512 finite overlapping systems', () => {
  const subsets = Array.from({ length: 8 }, (_, m) =>
    Array.from({ length: 3 }, (_, i) => i).filter(i => m & 1 << i));
  for (const a of subsets) for (const b of subsets) for (const c of subsets) {
    const result = makeSubsetCertificate(3, [a,b,c], [[0,Math.min(1,a.length)]], [2,1]);
    assert.equal(result.status,'exact');
    assert.equal(verifySubsetCertificate(result.certificate).status,'verified');
  }
});

test('subset certificate rejects coherent total-preserving tamper and malformed encodings', () => {
  const { certificate:c } = makeSubsetCertificate(8, [[0,1,2],[1,2,3]], [], [0,1]);
  const coherent = structuredClone(c);
  coherent.rows[0][1] = String(BigInt(coherent.rows[0][1]) + 1n);
  coherent.rows[1][1] = String(BigInt(coherent.rows[1][1]) - 1n);
  assert.equal(verifySubsetCertificate(coherent).status,'rejected');
  const total = structuredClone(c); total.total = '255';
  assert.equal(verifySubsetCertificate(total).status,'rejected');
  const order = structuredClone(c); order.rows.reverse();
  assert.throws(() => verifySubsetCertificate(order),TypeError);
  const extra = structuredClone(c); extra.unrelated = 'x';
  assert.throws(() => verifySubsetCertificate(extra),TypeError);
  const leading = structuredClone(c); leading.rows[0][1] = '0'+leading.rows[0][1];
  assert.throws(() => verifySubsetCertificate(leading),TypeError);
  const duplicate = structuredClone(c); duplicate.subsets[0].push(2);
  assert.throws(() => verifySubsetCertificate(duplicate),TypeError);
  assert.deepEqual(verifySubsetCertificate(c,{maxWork:0}),{status:'unknown',reason:'work',work:0});
});

test('subset certificate canonicalizes labelled sets and certifies exact empty support', () => {
  const a=makeSubsetCertificate(5, [[2,1],[0,3]], [[1,1],[0,1]], [1,0]);
  const b=makeSubsetCertificate(5, [[1,2],[3,0]], [[0,1],[1,1]], [1,0]);
  assert.deepEqual(a,b);
  const c=makeSubsetCertificate(5,[[0,1],[0,1]],[[0,0],[1,1]],[]);
  assert.equal(c.certificate.total,'0');
  assert.deepEqual(c.certificate.rows,[]);
  assert.equal(verifySubsetCertificate(c.certificate).status,'verified');
  const d=makeSubsetCertificate(1024,[[]],[],[]);
  assert.equal(d.certificate.total,String(2n**1024n));
  assert.equal(verifySubsetCertificate(d.certificate).status,'verified');
});
