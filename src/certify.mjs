import { Game, configure } from './game.mjs';
import { exclusion, integer } from './topology.mjs';
import { count } from './count.mjs';
import { verifyForced } from './oracle.mjs';
import { checkCertificatePath } from './certificate-check.mjs';
import { deal, random } from './random.mjs';
import { fallbackSpace, seededCandidate } from './layouts.mjs';

function validationGame(config, mines) {
  const game = new Game({ ...config, generator: 'custom', mines });
  return game;
}

export function certifyLayout(config, mines, opening, options = {}) {
  const start = performance.now();
  const maxMs = options.certMs ?? 5_000;
  const game = validationGame(config, mines);
  integer(opening, 0, game.topology.size - 1, 'Opening');
  if (game.firstClick === 'none') return { status: 'invalid', reason: 'The opening must be guaranteed safe.' };
  if (exclusion(game.topology, game.firstClick, opening).some(id => game.hidden[id])) {
    return { status: 'invalid', reason: 'The layout violates the guaranteed opening.' };
  }

  const path = [];
  let id = opening;
  let reason = { type: 'protected-opening' };
  while (game.status !== 'won') {
    if (performance.now() - start > maxMs || options.signal?.aborted) {
      return { status: 'unknown', reason: 'Certification budget exhausted.', path };
    }
    const added = game.apply({ type: 'reveal', id });
    path.push({ id, added, reason });
    if (game.status === 'lost') throw new Error('A certified move revealed a mine.');
    if (game.status === 'won') break;
    const problem = game.problem();
    const result = count(problem, options);
    if (result.status !== 'exact') return { status: 'unknown', reason: result.reason, path };
    const safe = result.proofs.find(proof => proof.value === 0);
    if (!safe) return { status: 'requires-risk', opening, path, state: problem, models: result.models };
    const checked = verifyForced(problem, safe, { ...options, witness: game.hidden });
    if (checked !== 'verified') return { status: checked, reason: 'Independent proof check did not pass.', path };
    id = safe.id;
    reason = { ...safe.reason, commitment: result.commitment };
  }
  return { status: 'certified', version: 1, opening, mines: game.mines, path, calibration: 'unsupported' };
}

export function verifyCertificate(config, certificate, options = {}) {
  const game = validationGame(config, certificate?.mines);
  checkCertificatePath(game, certificate, game.mines, options);
  for (const { id } of certificate.path) game.apply({ type: 'reveal', id });
  return game;
}

export function generateCertified(config, opening, options = {}) {
  const model = configure(config);
  const excluded = exclusion(model.topology, model.firstClick, opening);
  const attempts = integer(options.attempts ?? 64, 1, 2_000, 'Attempt cap');
  if (model.firstClick === 'none') throw new Error('Choose a protected opening.');
  if (model.total > model.topology.size - excluded.length) throw new Error('Too many mines for this opening.');
  const end = performance.now() + integer(options.generationMs ?? 5_000, 1, 120_000, 'Generation time limit in ms');
  const active = () => performance.now() < end && !options.signal?.aborted;
  const tryLayout = mines => certifyLayout(config, mines, opening, {
    ...options, certMs: Math.max(1, end - performance.now())
  });
  const failures = {};
  let attempted = 0;
  for (; attempted < attempts && active(); attempted++) {
    const result = tryLayout(seededCandidate(model, excluded, attempted));
    if (result.status === 'certified') return { ...result, attempts: attempted + 1, failures };
    failures[result.status] = (failures[result.status] ?? 0) + 1;
  }

  const space = attempted === attempts && active() ? fallbackSpace(model, excluded, options.fallbackLayouts) : null;
  let fallback;
  if (space) {
    fallback = { version: 1, layouts: space.layouts, visited: 0, failures: {} };
    for (const mines of space.candidates()) {
      if (!active()) break;
      fallback.visited++;
      const result = tryLayout(mines);
      if (result.status === 'certified') return { ...result, attempts: attempted, failures, fallback };
      fallback.failures[result.status] = (fallback.failures[result.status] ?? 0) + 1;
    }
  }
  const reason = fallback?.visited === space?.layouts && fallback?.visited
    ? 'Every layout in the bounded fallback was visited. No no-guess path was verified.'
    : 'No certificate found within the declared limits.';
  return { status: 'unresolved', attempts: attempted, failures, ...(fallback && { fallback }), reason };
}

export function synthesizeAmbiguous(config, opening, options = {}) {
  const model = configure(config);
  if (model.firstClick === 'none') throw new Error('Ambiguity synthesis requires a protected opening.');
  const excluded = exclusion(model.topology, model.firstClick, opening);
  if (model.total > model.topology.size - excluded.length) throw new Error('Too many mines for this opening.');
  const attempts = integer(options.attempts ?? 128, 1, 2_000, 'Attempt cap');
  const end = performance.now() + (options.generationMs ?? 5_000);
  let attempted = 0;
  for (; attempted < attempts && performance.now() < end && !options.signal?.aborted; attempted++) {
    const mines = deal(model.topology.size, model.total, excluded, random(JSON.stringify([model.seed, 'ambiguous-v1', attempted])));
    const result = certifyLayout(config, mines, opening, { ...options, certMs: Math.max(1, end - performance.now()) });
    if (result.status === 'requires-risk' && BigInt(result.models) > 1n) {
      return { ...result, mines, attempts: attempted + 1 };
    }
  }
  return { status: 'unresolved', attempts: attempted };
}
