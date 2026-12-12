import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const serve = fileURLToPath(new URL('../tools/serve.mjs', import.meta.url));

for (const value of ['abc', '-1', '0', '70000', '1.5', '80x', '']) {
  test('serve rejects FRONTIER_PORT=' + JSON.stringify(value) + ' with one error line', () => {
    const result = spawnSync(process.execPath, [serve], {
      env: { ...process.env, FRONTIER_PORT: value }, encoding: 'utf8', timeout: 5000,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^Invalid FRONTIER_PORT: /);
    assert.doesNotMatch(result.stderr, /ERR_SOCKET_BAD_PORT|\n\s+at /);
    assert.equal(result.stderr.trim().split('\n').length, 1);
  });
}

test('serve still starts on a valid FRONTIER_PORT', async () => {
  const child = spawn(process.execPath, [serve], { env: { ...process.env, FRONTIER_PORT: '43917' } });
  try {
    const line = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start')), 5000);
      child.stdout.on('data', chunk => { clearTimeout(timer); resolve(String(chunk)); });
      child.on('exit', code => { clearTimeout(timer); reject(new Error('exited ' + code)); });
    });
    assert.match(line, /127\.0\.0\.1:43917/);
  } finally {
    child.kill();
  }
});
