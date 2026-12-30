const UNIT = 34;
const HALF = UNIT / 2;
const HEX_X = 31;
const HEX_Y = 27;
const CLUES = ['', '#9de3bd', '#b5dedf', '#f6d391', '#eeb6a0', '#d7b4e9', '#cdbba3'];

export class Board {
  constructor(canvas, onSelect, onMove) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.onSelect = onSelect;
    this.onMove = onMove;
    this.view = { x: 0, y: 0, scale: 1 };
    this.pointers = new Map();
    this.active = 0;
    this.queue = null;

    new ResizeObserver(() => {
      const bounds = canvas.getBoundingClientRect();
      if (this.w === bounds.width && this.h === bounds.height) return;
      if (!this.fitted && this.w) {
        this.view.x += (bounds.width - this.w) / 2;
        this.view.y += (bounds.height - this.h) / 2;
      }
      this.w = bounds.width;
      this.h = bounds.height;
      this.dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(this.w * this.dpr));
      canvas.height = Math.max(1, Math.round(this.h * this.dpr));
      if (this.fitted) this.fit();
      else this.draw();
    }).observe(canvas);

    canvas.addEventListener('contextmenu', event => event.preventDefault());
    canvas.addEventListener('pointerdown', event => this.down(event));
    canvas.addEventListener('pointermove', event => this.move(event));
    canvas.addEventListener('pointerup', event => this.up(event));
    canvas.addEventListener('pointercancel', event => this.pointers.delete(event.pointerId));
    canvas.addEventListener('lostpointercapture', event => this.pointers.delete(event.pointerId));
    canvas.addEventListener('focus', () => this.draw());
    canvas.addEventListener('blur', () => {
      this.pointers.clear();
      this.draw();
    });
    canvas.addEventListener('wheel', event => {
      event.preventDefault();
      const { x, y } = this.point(event);
      this.zoom(Math.exp(-Math.max(-180, Math.min(180, event.deltaY)) * .002), x, y);
    }, { passive: false });
    canvas.addEventListener('keydown', event => this.key(event));
  }

  set(game, analysis, overlay) {
    const changed = this.game?.topology !== game.topology;
    // Restart, import and replay replace the game. A held pointer belongs to
    // the old state and must not reveal or flag a cell on the replacement.
    if (this.game !== game) this.pointers.clear();
    this.game = game;
    this.analysis = analysis;
    this.overlay = overlay;
    if (changed && this.active >= game.topology.size) this.active = 0;
    this.describe();
    this.draw();
  }

  describe() {
    const { active: id, game, canvas } = this;
    if (!game) return;
    const clue = game.visible[id];
    const location = game.topology.cells[id];
    canvas.dataset.active = String(id);
    canvas.setAttribute('aria-label', `Minefield. Cell ${id}, row ${location.y + 1}, column ${location.x + 1}, ${clue === null ? (game.flags.has(id) ? 'flagged' : 'covered') : `clue ${clue}`}.`);
  }

  center(cell) {
    return this.game.topology.kind === 'hex'
      ? { x: HALF + HEX_X * (cell.x + cell.y / 2), y: HALF + HEX_Y * cell.y }
      : { x: HALF + UNIT * cell.x, y: HALF + UNIT * cell.y };
  }

  fit() {
    this.fitted = true;
    if (!this.game || !this.w) return;
    const { width, height, kind } = this.game.topology;
    const bw = kind === 'hex' ? UNIT + HEX_X * (width - 1 + (height - 1) / 2) : width * UNIT;
    const bh = kind === 'hex' ? UNIT + HEX_Y * (height - 1) : height * UNIT;
    const scale = Math.min(1.45, Math.max(.045, Math.min((this.w - 28) / bw, (this.h - 28) / bh)));
    this.view = { scale, x: (this.w - bw * scale) / 2, y: (this.h - bh * scale) / 2 };
    this.draw();
  }

  zoom(factor, x = this.w / 2, y = this.h / 2) {
    if (!this.w) return;
    this.fitted = false;
    const old = this.view.scale;
    const scale = Math.max(.04, Math.min(5, old * factor));
    this.view.x = x - (x - this.view.x) * scale / old;
    this.view.y = y - (y - this.view.y) * scale / old;
    this.view.scale = scale;
    this.draw();
  }

  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  idAt(x, y) {
    const topology = this.game.topology;
    if (x < 0 || x >= topology.width || y < 0 || y >= topology.height) return -1;
    return topology.slots[y * topology.width + x] ?? -1;
  }

  hit(point) {
    const { x: ox, y: oy, scale } = this.view;
    const x = (point.x - ox) / scale;
    const y = (point.y - oy) / scale;
    if (this.game.topology.kind !== 'hex') return this.idAt(Math.floor(x / UNIT), Math.floor(y / UNIT));
    const row = Math.round((y - HALF) / HEX_Y);
    let selected = -1;
    let distance = 17 ** 2;
    for (let cy = row - 1; cy <= row + 1; cy++) {
      const col = Math.round((x - HALF) / HEX_X - cy / 2);
      const id = this.idAt(col, cy);
      if (id < 0) continue;
      const at = this.center(this.game.topology.cells[id]);
      const next = (x - at.x) ** 2 + (y - at.y) ** 2;
      if (next < distance) {
        selected = id;
        distance = next;
      }
    }
    return selected;
  }

  select(id, follow = false) {
    this.active = id;
    this.describe();
    if (follow) {
      const point = this.center(this.game.topology.cells[id]);
      const { x, y, scale } = this.view;
      const sx = x + point.x * scale;
      const sy = y + point.y * scale;
      const pad = Math.min(70, 1.5 * HALF * scale);
      if (sx < pad || sy < pad || sx > this.w - pad || sy > this.h - pad) {
        this.fitted = false;
        this.view.x = this.w / 2 - point.x * scale;
        this.view.y = this.h / 2 - point.y * scale;
      }
    }
    this.onSelect(id);
    this.draw();
  }

  down(event) {
    if (!this.game || ![0, 1, 2].includes(event.button)) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.canvas.focus({ preventScroll: true });
    const point = this.point(event);
    this.pointers.set(event.pointerId, { ...point, origin: point, moved: false, button: event.button });
    if (this.pointers.size > 1) for (const pointer of this.pointers.values()) pointer.moved = true;
  }

  move(event) {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    const point = this.point(event);
    const dx = point.x - pointer.x;
    const dy = point.y - pointer.y;
    if (Math.hypot(point.x - pointer.origin.x, point.y - pointer.origin.y) >= 5) pointer.moved = true;
    if (pointer.moved && pointer.button !== 2) {
      this.fitted = false;
      const other = [...this.pointers.values()].find(item => item !== pointer);
      if (other) {
        const before = Math.hypot(pointer.x - other.x, pointer.y - other.y);
        const after = Math.hypot(point.x - other.x, point.y - other.y);
        if (before > 2) this.zoom(after / before, (pointer.x + other.x) / 2, (pointer.y + other.y) / 2);
        this.view.x += dx / 2;
        this.view.y += dy / 2;
      } else {
        this.view.x += dx;
        this.view.y += dy;
      }
      this.draw();
    }
    Object.assign(pointer, point);
  }

  up(event) {
    const pointer = this.pointers.get(event.pointerId);
    this.pointers.delete(event.pointerId);
    if (!pointer || pointer.moved || pointer.button === 1) return;
    const point = this.point(event);
    // A browser may coalesce or drop pointermove events. The final sample
    // still has to qualify as a tap before it may reveal or flag a cell.
    if (Math.hypot(point.x - pointer.origin.x, point.y - pointer.origin.y) >= 5) return;
    const id = this.hit(point);
    if (id < 0) return;
    this.select(id);
    this.onMove(id, pointer.button === 2 ? 'flag' : 'mode');
  }

  key(event) {
    if (!this.game || event.altKey || event.metaKey || event.ctrlKey) return;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const direction = arrows[event.key];
    if (direction) {
      const topology = this.game.topology;
      const { x, y } = topology.cells[this.active];
      const [dx, dy] = direction;
      const [wx, wy] = topology.spec.wrap ?? [];
      for (let step = 1; step <= Math.max(topology.width, topology.height); step++) {
        const px = x + dx * step;
        const py = y + dy * step;
        const col = wx ? (px % topology.width + topology.width) % topology.width : px;
        const row = wy ? (py % topology.height + topology.height) % topology.height : py;
        const id = this.idAt(col, row);
        if (id >= 0) {
          this.select(id, true);
          break;
        }
      }
    } else if (event.key === 'Enter' || event.key === ' ') this.onMove(this.active, 'mode');
    else if (event.key.toLowerCase() === 'f') this.onMove(this.active, 'flag');
    else if (event.key === '+') this.zoom(1.25);
    else if (event.key === '-') this.zoom(.8);
    else if (event.key === '0') this.fit();
    else return;
    event.preventDefault();
  }

  draw() {
    if (this.queue !== null) return;
    this.queue = requestAnimationFrame(() => {
      this.queue = null;
      this.paint();
    });
  }

  visibleCells() {
    const { game, w, h } = this;
    const { x, y, scale } = this.view;
    const { width, height, kind, cells } = game.topology;
    const rowStep = kind === 'hex' ? HEX_Y : UNIT;
    const colStep = kind === 'hex' ? HEX_X : UNIT;
    const minRow = Math.max(0, Math.floor(-y / scale / rowStep) - 2);
    const maxRow = Math.min(height - 1, Math.ceil((h - y) / scale / rowStep) + 1);
    const visible = [];
    for (let row = minRow; row <= maxRow; row++) {
      const shift = kind === 'hex' ? row / 2 : 0;
      const minCol = Math.max(0, Math.floor(-x / scale / colStep - shift) - 2);
      const maxCol = Math.min(width - 1, Math.ceil((w - x) / scale / colStep - shift) + 1);
      for (let col = minCol; col <= maxCol; col++) {
        const id = this.idAt(col, row);
        if (id >= 0) visible.push(cells[id]);
      }
    }
    return visible;
  }

  paint() {
    const { ctx, game, w, h, dpr, canvas, active, analysis, overlay } = this;
    if (!game || !w) return;
    const { x, y, scale } = this.view;
    const topology = game.topology;
    const hex = topology.kind === 'hex';
    const graph = topology.kind === 'graph';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#111719';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#263436';
    for (let py = 11; py < h; py += 21) for (let px = 11; px < w; px += 21) ctx.fillRect(px, py, 1, 1);
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    const cells = this.visibleCells();
    canvas.dataset.drawn = String(cells.length);
    canvas.dataset.scale = scale.toFixed(3);

    if (graph && scale >= .3) {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#607977';
      ctx.beginPath();
      const displayed = new Set(cells.map(cell => cell.id));
      for (const cell of cells) {
        const from = this.center(cell);
        for (const neighbor of topology.adjacency[cell.id]) {
          if (neighbor < cell.id && displayed.has(neighbor)) continue;
          const to = this.center(topology.cells[neighbor]);
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
        }
      }
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const terminal = game.status === 'lost' || game.status === 'won';
    for (const cell of cells) {
      const { id } = cell;
      const at = this.center(cell);
      const value = game.visible[id];
      const risk = overlay ? analysis?.marginals?.[id] : null;
      const mine = terminal && Boolean(game.hidden?.[id]);
      const flag = game.flags.has(id);
      const selected = id === active;
      ctx.fillStyle = game.exploded === id ? '#90484a' : mine ? '#603c40' : value !== null ? '#202a2c' :
        risk?.forced === 0 ? '#345748' : risk?.forced === 1 ? '#5b453b' : risk?.p != null ? '#2a434b' : '#314043';
      ctx.strokeStyle = selected ? '#d2f5a3' : value !== null ? '#2e3a3d' : '#405254';
      ctx.lineWidth = selected ? 2 : .85;
      ctx.beginPath();
      if (hex) {
        for (let vertex = 0; vertex < 6; vertex++) {
          const angle = (vertex / 6 - 1 / 4) * Math.PI * 2;
          const vx = at.x + Math.cos(angle) * 16.3;
          const vy = at.y + Math.sin(angle) * 16.3;
          if (vertex === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
      } else if (graph) {
        ctx.arc(at.x, at.y, 12, 0, Math.PI * 2);
      } else ctx.roundRect(at.x - 15, at.y - 15, 30, 30, 5);
      ctx.fill();
      if (scale > .25 || selected) ctx.stroke();
      if (scale < .57) continue;

      ctx.font = 'bold 12px ui-monospace, monospace';
      if (flag || mine) {
        ctx.fillStyle = mine ? '#ffe4d8' : '#ffba81';
        ctx.fillText(mine ? '✹' : '⚑', at.x, at.y + 1);
      } else if (value) {
        ctx.fillStyle = CLUES[value] ?? '#f8e3d8';
        ctx.fillText(value, at.x, at.y + 1);
      } else if (risk && value === null) {
        ctx.fillStyle = risk.forced === 0 ? '#a4efc8' : risk.forced === 1 ? '#ffca9d' : '#aed0db';
        ctx.font = 'bold 9px ui-monospace, monospace';
        const text = risk.forced === 0 ? '○' : risk.forced === 1 ? '◆' : risk.p == null ? '' :
          risk.p >= .995 ? '>99' : risk.p < .005 ? '<1' : String(Math.round(risk.p * 100));
        ctx.fillText(text, at.x, at.y + 1);
      }
    }
  }
}
