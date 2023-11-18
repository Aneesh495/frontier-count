import { Game, replay } from '../src/game.mjs';
import { makeTopology } from '../src/topology.mjs';
import { comparePolicies } from '../src/policy.mjs';
import { Board } from './board.mjs';

const $ = id => document.getElementById(id);
const SAVE_KEY = 'frontier-count/replay/v1';
const MAX_SAVE = 4_000_000;
const DEFAULT = {
  topology: { kind: 'rect', width: 16, height: 12 }, total: 30,
  firstClick: 'halo', generator: 'uniform', seed: 'field-01'
};

let game;
let liveRecord;
let cursor = 0;
let result;
let policies;
let toast = '';
let mode = 'reveal';
let playback = null;
let saveTimer = null;
let worker;
let pending;
let serial = 0;

const board = new Board($('board'), renderSelection, (id, command) =>
  action({ id, type: command === 'mode' ? mode : command }));

function request(type, payload) {
  stopWork();
  if (!worker) {
    worker = new Worker('/web/worker.mjs', { type: 'module' });
    worker.onmessage = ({ data: { id, output, error } }) => {
      if (pending?.id !== id) return;
      const job = pending;
      pending = null;
      $('cancel').disabled = true;
      if (error) job.reject(new Error(error));
      else job.resolve(output);
    };
    worker.onerror = () => {
      pending?.reject(new Error('The analysis worker failed. Change the field or try again.'));
      pending = null;
      worker?.terminate();
      worker = null;
      $('cancel').disabled = true;
    };
  }
  return new Promise((resolve, reject) => {
    pending = { id: ++serial, resolve, reject, type };
    $('cancel').disabled = false;
    worker.postMessage({ type, payload, id: serial });
  });
}

function stopWork() {
  if (!pending) return;
  pending.reject(new DOMException('Analysis cancelled.', 'AbortError'));
  pending = null;
  worker?.terminate();
  worker = null;
  $('cancel').disabled = true;
}

function note(message) {
  toast = message;
  renderStatus();
}

function stopPlayback() {
  if (playback !== null) clearInterval(playback);
  playback = null;
  $('play').textContent = 'Play';
}

function adopt(next, record = next.record()) {
  stopPlayback();
  stopWork();
  game = next;
  liveRecord = record;
  cursor = record.moves.length;
  toast = '';
  board.active = 0;
  setMode('reveal');
  saveSoon();
  refresh(true);
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 80);
}

function persist() {
  if (!liveRecord) return;
  try {
    const json = JSON.stringify(liveRecord);
    if (json.length > MAX_SAVE) throw new Error('The replay exceeds browser persistence limits.');
    localStorage.setItem(SAVE_KEY, json);
  } catch {
    note('Browser save unavailable. Export a replay to keep this session.');
  }
}

function cellName(id) {
  const cell = game.topology.cells[id];
  return game.topology.kind === 'graph' ? `Cell ${id}` : `R${cell.y + 1} C${cell.x + 1} · #${id}`;
}

function displayCount(value) {
  return value.length <= 24 ? value : `${value.slice(0, 12)}…${value.slice(-5)} (${value.length} digits)`;
}

function renderStatus() {
  if (!game) return;
  let status = 'Choose a cell to open the field.';
  if (game.status === 'playing') status = `${game.remainingSafe} safe cells left.`;
  if (game.status === 'won') status = game.total === game.topology.size ? 'All eligible cells are mines. There are no safe cells to reveal.' : 'Field cleared.';
  if (game.status === 'lost') status = `Mine hit at ${cellName(game.exploded)}.`;
  $('status').textContent = toast || (cursor < liveRecord.moves.length
    ? 'Education replay. A move from here creates a new branch.' : status);
  $('terminal').hidden = !['won', 'lost'].includes(game.status);
  $('terminal').textContent = game.status === 'won' ? 'Field cleared' : 'Mine hit';
}

function renderField(fit = false) {
  const { topology, seed } = game;
  const geometry = topology.kind === 'graph' ? `Graph · ${topology.size} cells` :
    `${topology.width} × ${topology.height} ${topology.kind === 'hex' ? 'hex' : 'rect'}`;
  const wrap = topology.spec.wrap?.some(Boolean) ? ' · Wrapped' : '';
  const masked = topology.spec.mask?.length ? ` · ${topology.spec.mask.length} masked` : '';
  $('field-meta').textContent = `${geometry}${wrap}${masked} · Seed ${seed}`;
  $('mines').textContent = game.total;
  $('flags').textContent = game.flags.size;
  const safe = topology.size - game.total;
  $('clear').textContent = safe ? `${Math.floor((safe - game.remainingSafe) / safe * 100)}%` : '100%';
  $('scrub').max = liveRecord.moves.length;
  $('scrub').value = cursor;
  $('scrub').disabled = liveRecord.moves.length === 0;
  $('position').textContent = `${cursor} / ${liveRecord.moves.length}`;
  $('undo').disabled = cursor === 0;
  $('play').disabled = liveRecord.moves.length === 0;
  $('export-cert').disabled = !game.certificate && !(game.generator === 'custom' && game.first !== null);
  board.set(game, result, $('overlay').checked);
  if (fit) board.fit();
  renderStatus();
}

function renderSelection() {
  if (!game) return;
  const id = board.active;
  const clue = game.visible[id];
  const marginal = result?.marginals?.[id];
  const proof = result?.proofs?.find(item => item.id === id);
  const title = document.createElement('strong');
  title.textContent = cellName(id);
  const line = document.createElement('p');
  if (clue !== null) line.textContent = `Revealed clue ${clue} · ${game.topology.adjacency[id].length} neighbors`;
  else if (marginal) {
    const label = proof ? (proof.value === 0 ? 'Forced safe' : 'Forced mine') :
      (marginal.p === null ? 'Unresolved' : `${(marginal.p * 100).toFixed(2)}% mine risk`);
    const source = proof ? ` · ${proof.reason.type.replaceAll('-', ' ')}` : '';
    line.textContent = `${label}${source} · ${displayCount(marginal.numerator)} / ${displayCount(result.models)}`;
  } else line.textContent = game.flags.has(id) ? 'Flagged hypothesis' : 'Covered';
  $('selection').replaceChildren(title, line);
  if (proof?.reason.clues?.length) {
    const support = document.createElement('p');
    support.textContent = `Supporting clue IDs ${proof.reason.clues.join(', ')}`;
    $('selection').append(support);
  }
  $('verify').disabled = !proof;
  for (const control of ['trust-safe', 'trust-mine']) {
    $(control).disabled = clue !== null || ['won', 'lost'].includes(game.status);
  }
  $('clear-trust').disabled = !game.trusted.has(id);
  $('premise-list').textContent = game.trusted.size
    ? [...game.trusted].slice(0, 8).map(([cell, value]) => `#${cell} ${value ? 'mine' : 'safe'}`).join(' · ') +
      (game.trusted.size > 8 ? ` · +${game.trusted.size - 8}` : '')
    : 'Flags are hypotheses. Explicit premises affect the count.';
}

function renderAnalysis(state) {
  const exact = result?.status === 'exact';
  $('analysis-state').textContent = state;
  $('analysis-state').dataset.state = result?.status ?? 'pending';
  $('models').textContent = exact ? displayCount(result.models) : (result?.status === 'contradiction' ? '0' : '…');
  $('models').title = exact ? result.models.slice(0, 1500) : '';
  $('components').textContent = exact ? result.components.length : '–';
  $('off-frontier').textContent = exact ? result.offFrontier.length : '–';
  $('prior').textContent = result?.reason ?? (game.generator !== 'uniform' ? 'Counts use logical constraints. Calibration unsupported.' :
    game.first === null && game.firstClick !== 'none' ? 'Pre-opening count. Your choice sets the exclusion.' :
      `Uniform conditioned prior · Hash ${result?.commitment ?? 'pending'}`);
  populateFactors();
  renderSelection();
  renderPolicies();
}

function populateFactors() {
  const list = $('factor-list');
  if (!$('factors').open || !list) return;
  list.replaceChildren();
  const rows = result?.components ?? [];
  for (let i = 0; i < Math.min(40, rows.length); i++) {
    const factor = rows[i];
    const p = document.createElement('p');
    const polynomial = factor.polynomial.map(([degree, ways]) =>
      `${displayCount(ways)}·z^${degree}`).join(' + ');
    p.textContent = `#${i + 1} · ${factor.vars.length} cells · ${factor.method} · ${polynomial || '0'}`;
    list.append(p);
  }
  if (!rows.length || rows.length > 40) {
    const p = document.createElement('p');
    p.textContent = !rows.length ? 'No unresolved clue components.' : 'Export counts for all factors.';
    list.append(p);
  }
}

function renderPolicies() {
  const controls = $('policies');
  controls.replaceChildren();
  const active = !['won', 'lost'].includes(game.status) && cursor === liveRecord.moves.length;
  const needsOpening = game.first === null && game.firstClick !== 'none';
  $('compare').disabled = !active || !result || result.status === 'contradiction' || needsOpening;
  const forced = result?.proofs?.find(proof => proof.value === 0 && !game.flags.has(proof.id));
  $('hint').disabled = !forced || !active || game.first === null;
  const names = { local: 'Local logic', greedy: 'Minimum risk', information: 'Information gain', rollout: 'Rollout', optimal: 'Bounded optimal' };
  for (const [key, label] of Object.entries(names)) {
    const policy = policies?.[key];
    const row = document.createElement('div');
    row.className = 'policy-line';
    const text = document.createElement('span');
    const value = policy?.win ?? policy?.survival ?? policy?.risk;
    text.textContent = label + (Number.isFinite(value) ? ` · ${(value * 100).toFixed(1)}%` : '');
    row.append(text);
    if (policy?.id != null) {
      const select = document.createElement('button');
      select.textContent = `#${policy.id}`;
      select.title = policy.kind;
      select.addEventListener('click', () => board.select(policy.id, true));
      row.append(select);
    } else {
      const empty = document.createElement('span');
      empty.textContent = '–';
      row.append(empty);
    }
    controls.append(row);
  }
  if (needsOpening && active) {
    const footer = document.createElement('p');
    footer.textContent = 'Choose a protected opening to compare posterior policies.';
    controls.append(footer);
  }
  if (policies?.reason || policies?.posterior) {
    const footer = document.createElement('p');
    footer.textContent = policies.reason ?? `${policies.posterior.samples} ${policies.posterior.exhaustive ? 'exhaustive layouts' : 'accepted samples'}. Rollout reports horizon survival.`;
    controls.append(footer);
  }
}

function refresh(fit = false, analyze = true) {
  result = null;
  policies = null;
  renderField(fit);
  renderAnalysis(analyze ? 'Counting' : 'Playback');
  if (analyze) void analyzeField();
}

async function analyzeField() {
  const current = game;
  try {
    const problem = current.problem();
    const outcome = await request('count', { problem });
    if (current !== game) return;
    result = outcome;
    if (current.first !== null || current.firstClick === 'none') {
      policies = comparePolicies(current.topology, problem, outcome, { quick: true });
    }
    renderAnalysis({ exact: 'Exact', unknown: 'Unknown', contradiction: 'Contradiction' }[result.status]);
    renderField();
  } catch (error) {
    if (error.name !== 'AbortError') note(error.message);
  }
}

async function action(move) {
  stopPlayback();
  if (pending?.type === 'certify') return;
  const current = game;
  try {
    let certificate = null;
    if (move.type === 'reveal' && !current.flags.has(move.id) && current.first === null && current.generator === 'certified') {
      note('Searching for an independently verified no-guess layout…');
      certificate = await request('certify', { config: current.config, opening: move.id });
      if (game !== current) return;
      if (certificate.status !== 'certified') {
        note(`${certificate.reason} Attempts ${certificate.attempts}.`);
        return;
      }
    }
    const before = current.moves.length;
    current.apply(move, certificate);
    if (before === current.moves.length) return;
    const branch = cursor < liveRecord.moves.length;
    liveRecord = current.record();
    cursor = liveRecord.moves.length;
    const generation = certificate?.fallback
      ? `Certified after ${certificate.attempts} seed draws and ${certificate.fallback.visited} fallback layouts.`
      : certificate ? `Certified in ${certificate.attempts} attempts.` : '';
    toast = branch ? 'Education branch saved.' : generation;
    saveSoon();
    refresh();
  } catch (error) {
    if (error.name !== 'AbortError') note(error.message);
  }
}

function seek(index, analyze = true) {
  stopWork();
  toast = '';
  if (index === cursor + 1) {
    game.apply(liveRecord.moves[cursor], liveRecord.certificate);
  } else if (index !== cursor) {
    game = replay(liveRecord, index);
  }
  cursor = index;
  refresh(false, analyze);
}

function setMode(next) {
  mode = next;
  $('reveal-mode').setAttribute('aria-pressed', String(next === 'reveal'));
  $('flag-mode').setAttribute('aria-pressed', String(next === 'flag'));
}

function download(name, object) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(object, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function configFromForm() {
  const kind = $('geometry').value;
  function ids(input) {
    const value = $(input).value.trim();
    if (!value) return [];
    if (value.length > 300_000) throw new Error('The ID list is too long.');
    return value.split(',').map(id => {
      if (!/^\s*\d+\s*$/.test(id)) throw new Error('Enter comma-separated nonnegative integer IDs.');
      return Number(id);
    });
  }
  if (kind === 'graph' && $('graph').value.length > MAX_SAVE) throw new Error('Graph JSON exceeds the input limit.');
  const topology = kind === 'graph' ? { ...JSON.parse($('graph').value), kind } : {
    kind, width: Number($('width').value), height: Number($('height').value),
    wrap: [$('wrap-x').checked, $('wrap-y').checked], mask: ids('mask')
  };
  const generator = $('generator').value;
  return {
    topology, generator, total: Number($('total').value), seed: $('seed').value,
    firstClick: $('opening').value, ...(generator === 'custom' ? { mines: ids('mine-ids') } : {})
  };
}

function updateForm(source) {
  const isGraph = $('geometry').value === 'graph';
  for (const input of document.querySelectorAll('.grid-field')) input.hidden = isGraph;
  $('graph-field').hidden = !isGraph;
  $('custom-field').hidden = $('generator').value !== 'custom';
  try {
    const { size } = makeTopology(configFromForm().topology);
    if (source === 'density') $('total').value = Math.round(Number($('density').value) * size / 100);
    else $('density').value = Math.min(100, Math.max(0, 100 * Number($('total').value) / size)).toFixed(1);
  } catch { /* The submit handler displays validation errors. */ }
}

$('setup').onclick = () => {
  updateForm();
  $('form-error').textContent = '';
  $('config-dialog').showModal();
};
$('close-config').onclick = () => $('config-dialog').close();
$('config-form').addEventListener('input', event => updateForm(event.target.id));
$('config-form').onsubmit = event => {
  event.preventDefault();
  try {
    adopt(new Game(configFromForm()));
    $('config-dialog').close();
  } catch (error) {
    $('form-error').textContent = error.message;
  }
};
$('demo').onclick = async () => {
  try {
    const response = await fetch('/fixtures/wrapped.json');
    if (!response.ok) throw new Error('Wrapped demo is unavailable.');
    const fixture = await response.json();
    const next = new Game(fixture.config);
    for (const id of fixture.reveals) next.apply({ type: 'reveal', id });
    adopt(next);
    board.select(fixture.forced, true);
    note('Wrapped demo loaded. Inspect the budget-forced cell.');
  } catch (error) { note(error.message); }
};
$('cancel').onclick = () => {
  stopWork();
  note('Analysis cancelled.');
  renderAnalysis(result?.status === 'exact' ? 'Exact' : 'Cancelled');
};
$('reveal-mode').onclick = () => setMode('reveal');
$('flag-mode').onclick = () => setMode('flag');
$('overlay').onchange = () => renderField();
$('fit').onclick = () => board.fit();
$('in').onclick = () => board.zoom(1.25);
$('out').onclick = () => board.zoom(.8);
$('factors').ontoggle = populateFactors;
$('scrub').oninput = () => { stopPlayback(); seek(Number($('scrub').value)); };
$('undo').onclick = () => { stopPlayback(); if (cursor > 0) seek(cursor - 1); };
$('restart').onclick = () => adopt(new Game(game.config));
$('play').onclick = () => {
  if (playback !== null) {
    stopPlayback();
    void analyzeField();
    return;
  }
  if (cursor === liveRecord.moves.length) seek(0, false);
  $('play').textContent = 'Pause';
  playback = setInterval(() => {
    seek(cursor + 1, false);
    if (cursor === liveRecord.moves.length) {
      stopPlayback();
      void analyzeField();
    }
  }, 280);
};
$('trust-safe').onclick = () => action({ id: board.active, type: 'premise', value: 0 });
$('trust-mine').onclick = () => action({ id: board.active, type: 'premise', value: 1 });
$('clear-trust').onclick = () => action({ id: board.active, type: 'premise', value: null });
$('hint').onclick = () => {
  const proof = result?.proofs?.find(item => item.value === 0 && !game.flags.has(item.id));
  if (proof) {
    board.select(proof.id, true);
    void action({ id: proof.id, type: 'reveal' });
  }
};
$('verify').onclick = async () => {
  const proof = result?.proofs?.find(item => item.id === board.active);
  if (!proof) return;
  try {
    const status = await request('verify', { problem: game.problem(), proof });
    note(`Independent proof check: ${status}.`);
  } catch (error) { if (error.name !== 'AbortError') note(error.message); }
};
$('compare').onclick = async () => {
  if (!result) return;
  $('compare').disabled = true;
  try {
    const problem = game.problem();
    policies = await request('compare', {
      topology: game.topology.spec, problem, solved: result,
      limits: { allowed: problem.visible.flatMap((clue, id) => clue === null && !game.flags.has(id) ? [id] : []) }
    });
  } catch (error) { if (error.name !== 'AbortError') note(error.message); }
  renderPolicies();
};
$('save').onclick = () => download('frontier-replay.json', liveRecord);
$('export-count').onclick = () => {
  if (!result) return note('Run analysis before exporting counts.');
  const key = new Map();
  const table = [];
  const indices = result.marginals?.map(item => {
    if (item === null) return null;
    if (!key.has(item)) {
      key.set(item, table.length);
      table.push(item);
    }
    return key.get(item);
  });
  download('frontier-counts.json', {
    version: 1, problem: game.problem(), result: { ...result, marginals: indices, marginalTable: table }
  });
};
$('export-cert').onclick = async () => {
  try {
    const certificate = game.certificate ?? await request('custom-proof', {
      config: game.config, mines: game.mines, opening: game.first
    });
    if (certificate.status !== 'certified') return note(certificate.reason ?? 'This layout requires risk.');
    download('frontier-certificate.json', { config: game.config, certificate });
  } catch (error) { if (error.name !== 'AbortError') note(error.message); }
};
$('load').onclick = () => $('replay-file').click();
$('replay-file').onchange = async () => {
  const input = $('replay-file');
  try {
    const file = input.files[0];
    if (!file) return;
    if (file.size > MAX_SAVE) throw new Error('Replay exceeds the import limit.');
    const record = JSON.parse(await file.text());
    if (record.certificate) await request('check-certificate', { config: record.config, certificate: record.certificate });
    adopt(replay(record), record);
    note('Replay imported.');
  } catch (error) { if (error.name !== 'AbortError') note(error.message); }
  finally { input.value = ''; }
};
window.addEventListener('pagehide', persist);

try {
  const saved = localStorage.getItem(SAVE_KEY);
  if (!saved || saved.length > MAX_SAVE) throw new Error('Create the example field.');
  const record = JSON.parse(saved);
  adopt(replay(record), record);
} catch {
  const example = new Game(DEFAULT);
  example.apply({ type: 'reveal', id: 103 });
  adopt(example);
}
