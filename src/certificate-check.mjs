import { verifyForced } from './oracle.mjs';
import { exposure, mineClues } from './reveal.mjs';
import { exclusion, integer } from './topology.mjs';

// Call with a validated topology and canonical mine list. Replay the certificate's
// observations independently of player actions, flags and optional trusted premises.
export function checkCertificatePath({ topology, total, firstClick }, certificate, mines, options = {}) {
  if (certificate?.status !== 'certified' || certificate.version !== 1 ||
      certificate.calibration !== 'unsupported' || !Array.isArray(certificate.path)) {
    throw new Error('Invalid certificate shape.');
  }
  const opening = integer(certificate.opening, 0, topology.size - 1, 'Certificate opening');
  const { hidden, clues } = mineClues(topology, mines);
  const excluded = exclusion(topology, firstClick, opening);
  if (!certificate.path.length || certificate.path.length > topology.size ||
      firstClick === 'none' || certificate.path[0]?.id !== opening ||
      certificate.path[0]?.reason?.type !== 'protected-opening' ||
      excluded.some(id => hidden[id])) {
    throw new Error('Invalid protected opening or path length.');
  }

  const visible = new Array(topology.size).fill(null);
  const problem = { adjacency: topology.adjacency, visible, excluded, total };
  const end = performance.now() + (options.certMs ?? 5_000);
  let remaining = topology.size - total;
  for (const [index, step] of certificate.path.entries()) {
    const timeLeft = end - performance.now();
    if (timeLeft <= 0 || options.signal?.aborted) throw new Error('Certificate verification budget exhausted.');
    if (!remaining) throw new Error('Certificate has actions after completion.');
    const id = integer(step?.id, 0, topology.size - 1, 'Certificate cell');
    if (index && verifyForced(problem, { id, value: 0 }, {
      ...options, maxMs: Math.min(options.maxMs ?? 900, timeLeft), witness: hidden
    }) !== 'verified') {
      throw new Error(`Certificate move ${index + 1} is not independently proved safe.`);
    }
    const actual = exposure(topology, clues, visible, id);
    if (hidden[id] || !Array.isArray(step.added) || step.added.length !== actual.length ||
        actual.some((cell, i) => cell !== step.added[i])) {
      throw new Error(`Certificate observation mismatch at move ${index + 1}.`);
    }
    for (const cell of actual) visible[cell] = clues[cell];
    remaining -= actual.length;
  }
  if (remaining) throw new Error('Certificate ends before completion.');
}
