#!/usr/bin/env node
import { constants, openSync, fstatSync, readSync, closeSync } from 'node:fs';
import { makeSubsetCertificate } from '../src/subset-certificate.mjs';
import { verifySubsetCertificate } from '../src/subset-certificate-check.mjs';

const MAX_BYTES = 48 * 1024 * 1024;
function readJSON(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_BYTES)
      throw new Error('expected bounded regular JSON file');
    const chunks = [];
    let size = 0;
    const buffer = Buffer.alloc(65536);
    for (;;) {
      const count = readSync(fd,buffer,0,Math.min(buffer.length,MAX_BYTES+1-size),null);
      if (!count) break;
      size += count;
      if (size > MAX_BYTES) throw new Error('JSON byte limit exceeded');
      chunks.push(Buffer.from(buffer.subarray(0,count)));
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  } finally { closeSync(fd); }
}

try {
  const [command,path,...rest] = process.argv.slice(2);
  if (!path || rest.length || !['make','verify'].includes(command))
    throw new Error('usage: subset-study.mjs make|verify FILE');
  const input = readJSON(path);
  let result;
  if (command === 'make') {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== 4 || !['n','subsets','condition','axes'].every(k=>Object.hasOwn(input,k)))
      throw new Error('expected n, subsets, condition, axes');
    result = makeSubsetCertificate(input.n,input.subsets,input.condition,input.axes);
  } else result = verifySubsetCertificate(input);
  const output = command === 'make' && result.status === 'exact' ? result.certificate : result;
  const serialized = JSON.stringify(output);
  if (Buffer.byteLength(serialized) > MAX_BYTES) throw new Error('output byte limit exceeded');
  console.log(serialized);
  process.exitCode = result.status === 'unknown' ? 2 : result.status === 'rejected' ? 1 : 0;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
