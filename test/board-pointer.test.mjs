import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Board } from '../web/board.mjs';

function harness() {
  const listeners = new Map();
  const canvas = {
    dataset: {}, getContext: () => ({}),
    addEventListener(type, callback) { listeners.set(type, callback); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 102, height: 34 }),
    setPointerCapture() {}, focus() {}, setAttribute() {},
  };
  const original = [globalThis.ResizeObserver, globalThis.requestAnimationFrame];
  globalThis.ResizeObserver = class { observe() {} };
  globalThis.requestAnimationFrame = () => 1;
  const moves = [];
  const board = new Board(canvas, () => {}, (id, mode) => moves.push([id, mode]));
  board.set({
    topology: { kind: 'rect', width: 3, height: 1, size: 3, slots: [0,1,2],
      cells: [{id:0,x:0,y:0},{id:1,x:1,y:0},{id:2,x:2,y:0}] },
    visible: [null,null,null], flags: new Set(),
  }, null, false);
  const emit = (type, id, x, button = 0) =>
    listeners.get(type)?.({ pointerId: id, clientX: x, clientY: 17, button });
  return { board, moves, emit, restore() {
    [globalThis.ResizeObserver, globalThis.requestAnimationFrame] = original;
  } };
}

test('coalesced final drag does not turn into a reveal or flag', () => {
  const h = harness();
  try {
    h.emit('pointerdown', 1, 17);
    h.emit('pointerup', 1, 51);
    h.emit('pointerdown', 2, 17, 2);
    h.emit('pointerup', 2, 51, 2);
    assert.deepEqual(h.moves, []);
    h.emit('pointerdown', 3, 17);
    h.emit('pointerup', 3, 19);
    h.emit('pointerdown', 4, 51, 2);
    h.emit('pointerup', 4, 51, 2);
    assert.deepEqual(h.moves, [[0,'mode'],[1,'flag']]);
  } finally { h.restore(); }
});

test('lost capture and focus invalidate stale board gestures', () => {
  const h = harness();
  try {
    h.emit('pointerdown', 1, 17);
    h.emit('lostpointercapture', 1, 17);
    h.emit('pointerup', 1, 17);
    h.emit('pointerdown', 2, 51);
    h.emit('blur', 2, 51);
    h.emit('pointerup', 2, 51);
    assert.deepEqual(h.moves, []);
    assert.equal(h.board.pointers.size, 0);
    h.emit('pointerdown', 3, 85);
    h.emit('pointerup', 3, 85);
    assert.deepEqual(h.moves, [[2,'mode']]);
  } finally { h.restore(); }
});

test('a replacement game invalidates an old pointer while an analysis refresh preserves a tap', () => {
  const h = harness();
  try {
    h.emit('pointerdown', 1, 17);
    const old = h.board.game;
    h.board.set({...old,visible:old.visible.slice(),flags:new Set()}, null, false);
    h.emit('pointerup', 1, 17);
    assert.deepEqual(h.moves, []);
    assert.equal(h.board.pointers.size, 0);
    h.emit('pointerdown', 2, 51);
    h.board.set(h.board.game,{marginals:[]},true);
    h.emit('pointerup', 2, 51);
    assert.deepEqual(h.moves, [[1,'mode']]);
    h.emit('pointerdown', 3, 85, 2);
    h.board.set({...h.board.game,flags:new Set()}, null, false);
    h.emit('pointerup', 3, 85, 2);
    assert.deepEqual(h.moves, [[1,'mode']]);
  } finally { h.restore(); }
});
