import { makeTopology, integer, exclusion } from './topology.mjs';
import { random, deal, digest } from './random.mjs';

export const VERSION = 1;
export const HISTORY_LIMIT = 100_000;

export function configure(input) {
  if (!input || typeof input !== 'object') throw new Error('A game configuration is required.');
  const topology = makeTopology(input.topology);
  const total = integer(input.total, 0, topology.size, 'Mine total');
  const firstClick = input.firstClick ?? 'cell';
  const generator = input.generator ?? 'uniform';
  if (!['cell', 'halo', 'none'].includes(firstClick)) throw new Error('Invalid first-click rule.');
  if (!['uniform', 'certified', 'custom'].includes(generator)) throw new Error('Invalid generator.');
  if (generator === 'certified' && firstClick === 'none') throw new Error('Certified generation requires a protected opening.');
  if (total === topology.size && firstClick !== 'none') {
    throw new Error('An all-mine board requires no protected opening. Its win condition is already met.');
  }
  if (firstClick === 'halo') {
    let min = topology.size;
    for (const row of topology.adjacency) min = Math.min(min, row.length + 1);
    if (total > topology.size - min) throw new Error('No opening leaves enough eligible cells for these mines.');
  }
  const seed = String(input.seed ?? 'field-01');
  if (seed.length > 128) throw new Error('Use a seed of at most 128 characters.');
  return { topology, total, firstClick, generator, seed };
}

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

export class Game {
  constructor(input) {
    const { topology, total, seed, generator, firstClick } = configure(input);
    Object.assign(this, { topology, total, seed, generator, firstClick });
    this.config = { topology: topology.spec, total, seed, generator, firstClick };
    this.visible = new Array(topology.size).fill(null);
    this.flags = new Set();
    this.trusted = new Map();
    this.moves = [];
    this.remainingSafe = topology.size - total;
    this.status = this.remainingSafe === 0 ? 'won' : 'ready';
    this.first = null;
    this.excluded = [];
    this.mines = null;
    this.exploded = null;
    this.certificate = null;
    if (generator === 'custom' && !input.mines) throw new Error('Custom boards require explicit mine IDs.');
    if (input.mines !== undefined) {
      if (generator !== 'custom') throw new Error('Only custom boards accept explicit mines.');
      this.config.mines = this.validateMines(input.mines);
      this.install(this.config.mines);
    } else if (this.remainingSafe === 0) {
      this.install(this.topology.cells.map(cell => cell.id));
    }
  }

  validateMines(mines) {
    if (!Array.isArray(mines) || mines.length !== this.total || new Set(mines).size !== this.total) {
      throw new Error('Explicit mine IDs must be unique and match the mine total.');
    }
    return mines.map(id => integer(id, 0, this.topology.size - 1, 'Mine ID')).sort((a, b) => a - b);
  }

  install(mines) {
    this.mines = this.validateMines(mines);
    Object.assign(this, mineClues(this.topology, this.mines));
  }

  problem() {
    return {
      adjacency: this.topology.adjacency,
      visible: this.visible.slice(),
      total: this.total,
      excluded: this.excluded.slice(),
      trusted: [...this.trusted],
      prior: this.generator === 'uniform' ? 'uniform' : 'unsupported'
    };
  }

  apply(action, certified = null) {
    if (!action || typeof action !== 'object') throw new Error('A game action is required.');
    const id = integer(action.id, 0, this.topology.size - 1, 'Cell');
    const terminal = this.status === 'lost' || this.status === 'won';
    if (action.type === 'premise') {
      if (![0, 1, null].includes(action.value)) throw new Error('A premise is safe, mined, or cleared.');
      const value = action.value;
      if (value === null ? !this.trusted.has(id) :
        terminal || this.visible[id] !== null || this.trusted.get(id) === value) return [];
      if (this.moves.length >= HISTORY_LIMIT) throw new Error('Replay action limit reached.');
      if (value === null) this.trusted.delete(id);
      else this.trusted.set(id, value);
      this.moves.push({ type: 'premise', id, value });
      return [];
    }
    if (terminal || this.visible[id] !== null) return [];
    if (this.moves.length >= HISTORY_LIMIT) throw new Error('Replay action limit reached.');
    if (action.type === 'flag') {
      if (this.flags.has(id)) this.flags.delete(id);
      else this.flags.add(id);
      this.moves.push({ type: 'flag', id });
      return [];
    }
    if (action.type !== 'reveal') throw new Error('Unknown action.');
    if (this.flags.has(id)) return [];
    if (this.first === null) {
      const excluded = exclusion(this.topology, this.firstClick, id);
      if (this.generator === 'uniform') {
        this.install(deal(this.topology.size, this.total, excluded, random(this.seed)));
      } else if (this.generator === 'certified') {
        if (!certified?.mines || certified.opening !== id || certified.status !== 'certified') {
          throw new Error('Generate and verify a no-guess board for this opening first.');
        }
        const mines = this.validateMines(certified.mines);
        if (excluded.some(cell => mines.includes(cell))) throw new Error('Certificate violates the opening rule.');
        this.install(mines);
        this.certificate = certified;
      } else if (excluded.some(cell => this.hidden[cell])) {
        throw new Error('This opening conflicts with the custom layout and first-click rule.');
      }
      this.excluded = excluded;
      this.first = id;
    }

    this.moves.push({ type: 'reveal', id });
    if (this.hidden[id]) {
      this.exploded = id;
      this.status = 'lost';
      return [id];
    }
    const added = exposure(this.topology, this.clues, this.visible, id);
    for (const cell of added) {
      this.visible[cell] = this.clues[cell];
      this.flags.delete(cell);
    }
    this.remainingSafe -= added.length;
    this.status = this.remainingSafe === 0 ? 'won' : 'playing';
    return added;
  }

  record() {
    return {
      version: VERSION, config: this.config, moves: this.moves.slice(), certificate: this.certificate,
      result: this.fingerprint()
    };
  }

  fingerprint() {
    return {
      status: this.status, first: this.first, remainingSafe: this.remainingSafe, exploded: this.exploded,
      digest: digest(JSON.stringify([
        this.visible, [...this.flags].sort((a, b) => a - b), [...this.trusted].sort((a, b) => a[0] - b[0])
      ]))
    };
  }
}

export function replay(record, through = record?.moves?.length) {
  if (record?.version !== VERSION || !Array.isArray(record.moves) || record.moves.length > HISTORY_LIMIT) {
    throw new Error('Unsupported or oversized replay.');
  }
  integer(through, 0, record.moves.length, 'Replay position');
  const game = new Game(record.config);
  for (let index = 0; index < through; index++) {
    const length = game.moves.length;
    game.apply(record.moves[index], record.certificate);
    if (game.moves.length === length) throw new Error(`Replay action ${index + 1} has no effect.`);
  }
  if (through === record.moves.length &&
      JSON.stringify(game.fingerprint()) !== JSON.stringify(record.result)) {
    throw new Error('Replay outcome does not match the recorded state.');
  }
  return game;
}
