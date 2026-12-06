export function mineClues(topology, mines) {
  const hidden = new Uint8Array(topology.size);
  for (const id of mines) hidden[id] = 1;
  const clues = topology.adjacency.map(row => row.reduce((sum, id) => sum + hidden[id], 0));
  return { hidden, clues };
}

// Flags affect drawing and input, so they never change the information yielded by a reveal.
export function exposure(topology, clues, visible, start) {
  if (visible[start] !== null) return [];
  const added = [start];
  const visited = new Set(added);
  for (let index = 0; index < added.length; index++) {
    const cell = added[index];
    if (clues[cell] !== 0) continue;
    for (const next of topology.adjacency[cell]) {
      if (visible[next] === null && !visited.has(next)) {
        visited.add(next);
        added.push(next);
      }
    }
  }
  return added;
}

