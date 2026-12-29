import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { wrappedDemo } from './demo.mjs';
import { certifiedConfig } from './workloads.mjs';
import { writeJson, writeAtomic } from './io.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
function findChrome() {
  const candidates = [
    process.env.FRONTIER_CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ].filter(Boolean);
  const path = candidates.find(file => existsSync(file));
  if (!path) throw new Error('Set FRONTIER_CHROME to a Chromium executable.');
  return path;
}

async function until(fn, label, maxMs = 7000) {
  const start = performance.now();
  while (performance.now() - start < maxMs) {
    const value = await fn();
    if (value) return value;
    await delay(25);
  }
  throw new Error(`Timed out: ${label}`);
}

class Protocol {
  constructor(socket) {
    this.socket = socket;
    this.sequence = 0;
    this.pending = new Map();
    this.exceptions = [];
    socket.addEventListener('close', () => {
      for (const held of this.pending.values()) {
        clearTimeout(held.timer);
        held.reject(new Error('Browser protocol connection closed.'));
      }
      this.pending.clear();
    });
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === 'Runtime.exceptionThrown') this.exceptions.push(message.params);
      if (!message.id) return;
      const held = this.pending.get(message.id);
      if (!held) return;
      this.pending.delete(message.id);
      clearTimeout(held.timer);
      if (message.error) held.reject(new Error(message.error.message));
      else held.resolve(message.result);
    });
  }

  send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Browser protocol timed out: ${method}`));
      }, 7000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
}

async function stop(child, graceMs = 0) {
  if (!child || child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const closed = once(child, 'exit');
  const gone = timeout => Promise.race([closed.then(() => true), delay(timeout, false, { ref: false })]);
  if (graceMs && await gone(graceMs)) return;
  child.kill();
  if (!await gone(2500)) {
    child.kill('SIGKILL');
    await closed;
  }
}

export async function browserRun(output, scratchRoot) {
  await mkdir(output, { recursive: true });
  await mkdir(scratchRoot, { recursive: true });
  const scratch = await mkdtemp(join(scratchRoot, 'chromium-'));
  let chrome;
  let server;
  let socket;
  let connection;
  let serverLog = '';
  let chromeLog = '';
  const results = [];
  const started = performance.now();
  try {
    const binary = findChrome();
    // The public CLI intentionally rejects port zero; reserve an available loopback port for this harness.\n    const probe = createServer();\n    probe.listen(0, '127.0.0.1');\n    await once(probe, 'listening');\n    const listenPort = probe.address().port;\n    await new Promise((done, fail) => probe.close(error => error ? fail(error) : done()));\n    server = spawn(process.execPath, ['tools/serve.mjs'], {\n      cwd: root, env: { ...process.env, FRONTIER_PORT: String(listenPort) }, stdio: ['ignore', 'pipe', 'pipe']\n    });
    server.stdout.on('data', bytes => { serverLog = (serverLog + bytes).slice(-20_000); });
    server.stderr.on('data', bytes => { serverLog = (serverLog + bytes).slice(-20_000); });
    const url = await until(() => serverLog.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0], 'local HTTP listener');

    const chromeArgs = [
      '--headless=new', '--no-first-run', '--disable-background-networking',
      '--disable-component-update', '--disable-sync', '--disable-extensions',
      '--disable-default-apps', '--disable-breakpad', '--remote-debugging-port=0',
      `--user-data-dir=${scratch}`, 'about:blank'
    ];
    if (process.env.CI === 'true' && process.env.FRONTIER_CHROME_NO_SANDBOX === '1') {
      chromeArgs.unshift('--no-sandbox');
    }
    chrome = spawn(binary, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
    chrome.stderr.on('data', bytes => { chromeLog = (chromeLog + bytes).slice(-20_000); });
    const endpoint = await until(async () => {
      try {
        const [port, path] = (await readFile(join(scratch, 'DevToolsActivePort'), 'utf8')).trim().split('\n');
        return path && `ws://127.0.0.1:${port}${path}`;
      } catch { return null; }
    }, 'Chromium DevTools endpoint', 15000);
    socket = new WebSocket(endpoint);
    await Promise.race([once(socket, 'open'), delay(7000, null, { ref: false }).then(() => { throw new Error('Browser socket did not open.'); })]);
    connection = new Protocol(socket);
    const browser = await connection.send('Browser.getVersion');
    const target = await connection.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await connection.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    const send = (method, params) => connection.send(method, params, sessionId);
    await send('Runtime.enable');
    await send('Page.enable');
    await send('DOM.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1380, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });
    async function evaluate(expression) {
      const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
      return reply.result.value;
    }
    async function readPage(expression) {
      try {
        return await evaluate(expression);
      } catch (error) {
        if (/execution context was destroyed|cannot find context/i.test(error.message)) return undefined;
        throw error;
      }
    }
    const text = async id =>
      await readPage(`document.getElementById(${JSON.stringify(id)})?.textContent`) ?? '';
    const click = id => evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
    const state = value => until(async () => await text('analysis-state') === value, value);
    async function key(key, code, virtual) {
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: virtual });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtual });
    }
    async function step(name, fn) {
      const start = performance.now();
      const details = await fn();
      results.push({ name, status: 'passed', ms: performance.now() - start, details });
    }
    async function screenshot(name) {
      const picture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeAtomic(join(output, name), Buffer.from(picture.data, 'base64'));
      return name;
    }

    await step('desktop-startup', async () => {
      await state('Exact');
      assert.match(await text('field-meta'), /16 × 12 rect/);
      const drawn = await until(async () => await evaluate('Number(document.querySelector("canvas").dataset.drawn)'), 'first canvas frame');
      assert.equal(drawn, 192);
      return { drawn, screenshot: await screenshot('desktop.png') };
    });

    await step('wrapped-coupling-proof', async () => {
      await click('demo');
      await until(async () => await text('models') === '8', 'wrapped model count');
      assert.equal(await text('components'), '2');
      assert.match(await text('selection'), /Forced safe.*model count/);
      await click('verify');
      await until(async () => (await text('status')).includes('verified'), 'independent proof badge');
      return { models: await text('models'), components: await text('components'), selection: await text('selection'),
        screenshot: await screenshot('wrapped.png') };
    });

    await step('keyboard-flag-and-undo', async () => {
      await evaluate('document.querySelector("canvas").focus()');
      await key('f', 'KeyF', 70);
      await until(async () => await text('flags') === '1', 'flag placed');
      await state('Exact');
      assert.equal(await text('models'), '8');
      await click('undo');
      await until(async () => await text('flags') === '0', 'flag undone');
      assert.match(await text('status'), /Education replay/);
      await evaluate('document.querySelector("canvas").focus()');
      await key('Enter', 'Enter', 13);
      await until(async () => (await text('selection')).includes('Revealed clue'), 'keyboard replay branch reveal');
      assert.match(await text('status'), /Education branch saved/);
      assert.equal(await text('position'), '8 / 8');
      return { position: await text('position'), selection: await text('selection') };
    });

    await step('replay-playback-restart-and-import', async () => {
      await click('play');
      await until(async () => await text('play') === 'Pause', 'playing timeline');
      await until(async () => await text('play') === 'Play', 'finished timeline');
      assert.equal(await text('position'), '8 / 8');
      await click('restart');
      assert.equal(await text('position'), '0 / 0');
      assert.match(await text('field-meta'), /split-k/);
      const file = join(scratch, 'seed-replay.json');
      const demo = await wrappedDemo();
      await writeJson(file, demo.record);
      const { root } = await send('DOM.getDocument');
      const input = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#replay-file' });
      await send('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [file] });
      await until(async () => await text('status') === 'Replay imported.', 'imported recorded run');
      assert.equal(await text('position'), '8 / 8');
      await delay(120);
      const originalDocument = await evaluate('performance.timeOrigin');
      await send('Page.reload');
      await until(async () => {
        const documentStarted = await readPage('performance.timeOrigin');
        return documentStarted && documentStarted !== originalDocument && await text('position') === '8 / 8';
      }, 'reloaded saved game');
      return { position: await text('position'), renderState: await text('status') };
    });

    await step('contradiction-and-cancellation', async () => {
      await click('demo');
      await until(async () => await text('models') === '8', 'wrapped fixture');
      await evaluate('document.getElementById("compare").click(); document.getElementById("cancel").click()');
      assert.match(await text('status'), /cancelled/);
      await evaluate('document.getElementById("premises").open = true');
      await click('trust-mine');
      await state('Contradiction');
      assert.equal(await text('models'), '0');
      const capture = await screenshot('contradiction.png');
      await click('clear-trust');
      await state('Exact');
      assert.equal(await text('models'), '8');
      return { afterRecovery: await text('models'), screenshot: capture };
    });

    await step('custom-map-and-terminal', async () => {
      await click('setup');
      await evaluate(`
        document.getElementById('geometry').value = 'graph';
        document.getElementById('geometry').dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('graph').value = '{"size":4,"edges":[[0,0]]}';
        document.getElementById('total').value = 0;
        document.getElementById('total').dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('config-form').requestSubmit();
      `);
      assert.match(await text('form-error'), /simple and unique/);
      await evaluate(`
        document.getElementById('graph').value = '{"size":4,"edges":[[0,1],[1,2],[2,3]]}';
        document.getElementById('config-form').requestSubmit();
      `);
      await state('Exact');
      assert.match(await text('field-meta'), /Graph · 4 cells/);
      await evaluate('document.querySelector("canvas").focus()');
      await key('ArrowRight', 'ArrowRight', 39);
      assert.equal(await evaluate('document.querySelector("canvas").dataset.active'), '1');
      await key('Enter', 'Enter', 13);
      await until(async () => await text('clear') === '100%', 'terminal clear');
      assert.equal(await text('terminal'), 'Field cleared');
      return { action: 'Keyboard reveal of graph cell 1', progress: await text('clear') };
    });

    await step('bounded-policy-comparison', async () => {
      await click('setup');
      await evaluate(`
        document.getElementById('geometry').value = 'graph';
        document.getElementById('opening').value = 'cell';
        document.getElementById('generator').value = 'uniform';
        document.getElementById('graph').value = '{"size":3,"edges":[[0,1],[0,2]]}';
        document.getElementById('total').value = 1;
        document.getElementById('total').dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('config-form').requestSubmit();
      `);
      await state('Exact');
      assert.ok(await evaluate('document.getElementById("compare").disabled'));
      await evaluate('document.querySelector("canvas").focus()');
      await key('Enter', 'Enter', 13);
      await state('Exact');
      await until(async () => await text('models') === '2', 'two indistinguishable layouts');
      await click('compare');
      await until(async () => (await text('policies')).includes('Bounded optimal · 50.0%'), 'bounded policy result');
      const display = await text('policies');
      assert.match(display, /Rollout · 50\.0%/);
      return { optimal: .5, rollout: .5, display };
    });

    await step('certified-ui-play', async () => {
      const config = certifiedConfig('graph', 2);
      await click('setup');
      await evaluate(`
        document.getElementById('generator').value = 'certified';
        document.getElementById('opening').value = 'cell';
        document.getElementById('seed').value = ${JSON.stringify(config.seed)};
        document.getElementById('total').value = ${config.total};
        document.getElementById('graph').value = ${JSON.stringify(JSON.stringify(config.topology))};
        document.getElementById('generator').dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('config-form').requestSubmit();
      `);
      await state('Exact');
      await evaluate('document.querySelector("canvas").focus()');
      for (let i = 0; i < 3; i++) await key('ArrowRight', 'ArrowRight', 39);
      await key('ArrowDown', 'ArrowDown', 40);
      assert.equal(await evaluate('document.querySelector("canvas").dataset.active'), '7');
      await key('Enter', 'Enter', 13);
      await until(async () => (await text('status')).includes('fallback layouts'), 'fallback certificate generated by browser');
      await state('Exact');
      assert.match(await text('prior'), /Calibration unsupported/);
      let deductions = 0;
      while (await text('clear') !== '100%' && deductions < 15) {
        assert.equal(await evaluate('document.getElementById("hint").disabled'), false);
        await click('hint');
        await state('Exact');
        deductions++;
      }
      assert.equal(await text('clear'), '100%');
      assert.equal(await text('terminal'), 'Field cleared');
      assert.equal(await evaluate('document.getElementById("export-cert").disabled'), false);
      return { deductions, fallback: true, progress: await text('clear'), prior: await text('prior') };
    });

    await step('large-field-viewport-culling', async () => {
      await click('setup');
      await evaluate(`
        document.getElementById('geometry').value = 'rect';
        document.getElementById('generator').value = 'uniform';
        document.getElementById('geometry').dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('width').value = 200;
        document.getElementById('height').value = 200;
        document.getElementById('total').value = 6000;
        document.getElementById('config-form').requestSubmit();
      `);
      await until(async () => await evaluate('Number(document.querySelector("canvas").dataset.drawn) === 40000'), 'fit renders entire large field');
      const samples = await evaluate(`(async () => {
        const deltas = [];
        for (let step = 0; step < 12; step++) {
          const now = performance.now();
          document.getElementById('in').click();
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          deltas.push(performance.now() - now);
        }
        return deltas;
      })()`);
      const drawn = await evaluate('Number(document.querySelector("canvas").dataset.drawn)');
      assert.ok(drawn > 0 && drawn < 2000, `Expected culled zoomed field, saw ${drawn}`);
      return { total: 40000, drawn, framePairMs: samples };
    });

    await step('mobile-touch-zoom-and-resize', async () => {
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
      await click('demo');
      await until(async () => await text('models') === '8', 'wrapped demo on mobile');
      const fitFrame = label => until(async () => {
        const frame = await evaluate(`(() => {
          const canvas = document.querySelector('canvas');
          const r = canvas.getBoundingClientRect();
          return {
            x: r.x + r.width / 2, y: r.y + r.height / 2,
            width: r.width, backingWidth: canvas.width, viewportWidth: innerWidth,
            drawn: Number(canvas.dataset.drawn), scale: Number(canvas.dataset.scale),
            expected: Math.min(1.45, (r.width - 28) / (8 * 34), (r.height - 28) / (4 * 34))
          };
        })()`);
        return frame.viewportWidth === 390 && frame.backingWidth === Math.round(frame.width) &&
          frame.drawn === 24 && Math.abs(frame.scale - frame.expected) < .002 ? frame : null;
      }, label);
      await click('fit');
      const { scale: before, x, y } = await fitFrame('mobile fit before touch');
      const scale = () => evaluate('Number(document.querySelector("canvas").dataset.scale)');
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - 20, y, id: 0 },
        { x: x + 20, y, id: 1 }] });
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 60, y, id: 0 },
        { x: x + 60, y, id: 1 }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await until(async () => await scale() > before * 1.1, 'pinch zoom');
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
      const after = await scale();
      await click('fit');
      const { scale: refit } = await fitFrame('fit after touch');
      assert.ok(Math.abs(refit - before) < .002, 'Fit should restore the measured mobile scale.');
      const image = await screenshot('mobile.png');
      const target = await evaluate(`(() => {
        const canvas = document.querySelector('canvas');
        const r = canvas.getBoundingClientRect();
        const scale = Number(canvas.dataset.scale);
        return {
          x: r.x + (r.width - 8 * 34 * scale) / 2 + 1.5 * 34 * scale,
          y: r.y + (r.height - 4 * 34 * scale) / 2 + .5 * 34 * scale
        };
      })()`);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...target, id: 0 }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await until(async () => (await text('selection')).includes('Revealed clue'), 'touch revealed the rendered forced cell');
      return { before, after, refit, viewport: [390, 844], selection: await text('selection'), screenshot: image };
    });
    assert.deepEqual(connection.exceptions, []);
    const report = { status: 'passed', browser, url, elapsedMs: performance.now() - started, results };
    await writeJson(join(output, 'browser.json'), report);
    return report;
  } catch (error) {
    await writeJson(join(output, 'browser.json'), {
      status: 'failed', error: error.message, stack: error.stack, elapsedMs: performance.now() - started, results
    });
    throw error;
  } finally {
    const graceful = connection && socket.readyState === WebSocket.OPEN;
    if (graceful) {
      await Promise.race([
        connection.send('Browser.close').catch(() => {}),
        delay(500, undefined, { ref: false })
      ]);
    }
    socket?.close();
    await Promise.all([stop(chrome, graceful ? 1500 : 0), stop(server)]);
    await writeAtomic(join(output, 'browser.log'), `[server]\n${serverLog}\n[chromium]\n${chromeLog}\n`);
    await rm(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = resolve(process.argv[2] ?? 'evidence/browser');
  browserRun(target, resolve(process.env.FRONTIER_SCRATCH ?? join(dirname(target), 'scratch')))
    .then(report => console.log(JSON.stringify({ status: report.status, scenarios: report.results.length, elapsedMs: report.elapsedMs })))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
