import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boardMm, emptyBoard, readBoard, serialiseBoard } from '../public/model/board.js';
import { applySegment } from '../public/editing/stroke.js';
import { inspectBoard, collectRegions } from '../public/analysis/inspection.js';
import { contours } from '../public/output/contours.js';
import { buildArtifact } from '../public/output/artifacts.js';
import { DraftSession, STORAGE_KEY, restoreBoard } from '../public/workspace/session.js';

function sample(key) {
  const file = new URL('../public/samples/' + key + '.json', import.meta.url);
  return readBoard(JSON.parse(readFileSync(file, 'utf8')));
}

function memory() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
}

test('one bridge reconnects the leaf, replaces five apertures and changes release', () => {
  const loose = sample('loose');
  const start = inspectBoard(loose);
  assert.equal(start.islands.length, 1);
  assert.equal(start.gapCount, 0);
  assert.equal(start.canCut, false);
  assert.throws(() => buildArtifact(loose, 'cut'), /悬空/);
  const fixed = applySegment(loose, 'bridge', { x: 5, y: 10 }, { x: 9, y: 10 });
  assert.deepEqual(fixed.rows, sample('bridged').rows);
  const result = inspectBoard(fixed);
  assert.equal(result.islands.length, 0);
  assert.equal(result.gapCount, 5);
  assert.equal(result.gapRegions.length, 1);
  assert.equal(result.openCount, start.openCount - 5);
  assert.equal(result.targetCount, start.targetCount);
  assert.equal(result.canCut, true);
  assert.match(buildArtifact(fixed, 'cut'), /width="56mm" height="40mm" viewBox="0 0 28 20"/);
  assert.doesNotMatch(buildArtifact(fixed, 'cut'), /ink-gaps|detached-paper/);
  assert.match(buildArtifact(fixed, 'proof'), /id="ink-gaps"[^>]+ d="M[^"]+Z"/);
});

test('diagonal cells never act as a physical paper join', () => {
  const report = inspectBoard(sample('corner'));
  assert.equal(report.islands.length, 1);
  assert.ok(report.islands[0].cells.includes(6 * 17 + 8));
  const gap = Uint8Array.of(1, 0, 0, 1);
  assert.deepEqual(collectRegions(gap, 2, 2).map(r => r.cells), [[0], [3]]);
  assert.equal(contours(gap, 2, 2).length, 2);
});

test('painting respects the rim and can reverse a bridge without repainting paper', () => {
  const board = emptyBoard('细网', 8, 6, 0.33);
  const start = { x: 0, y: 2 };
  const end = { x: 7, y: 2 };
  assert.deepEqual(boardMm(board), { width: 2.64, height: 1.98 });
  const ink = applySegment(board, 'ink', start, end);
  assert.equal(ink.rows[2], '.oooooo.');
  const bridged = applySegment(ink, 'bridge', { x: 2, y: 2 }, { x: 4, y: 2 });
  assert.equal(bridged.rows[2], '.obbboo.');
  assert.equal(applySegment(bridged, 'bridge', { x: 2, y: 3 }), bridged);
  assert.deepEqual(applySegment(bridged, 'release', start, end).rows, ink.rows);
  assert.equal(applySegment(bridged, 'paper', { x: 3, y: 2 }).rows[2], '.ob.boo.');
  assert.throws(() => buildArtifact(board, 'cut'), /先画/);
});

function filledAt(rings, x, y) {
  let filled = false;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if ((a.y > y) !== (b.y > y) && x < a.x) filled = !filled;
    }
  }
  return filled;
}

test('every 3×3 mask survives vector contour tracing, including holes and corner touches', () => {
  for (let bits = 0; bits < 512; bits++) {
    const mask = Uint8Array.from({ length: 9 }, (_, i) => (bits >> i) & 1);
    const rings = contours(mask, 3, 3);
    for (const ring of rings) {
      assert.ok(ring.length >= 4);
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        assert.notEqual(a.x === b.x, a.y === b.y);
      });
    }
    mask.forEach((value, i) => {
      assert.equal(filledAt(rings, i % 3 + 0.5, Math.floor(i / 3) + 0.5), Boolean(value), 'mask ' + bits);
    });
  }
});

test('complete strokes persist once, cancelled work disappears, and branching clears redo', () => {
  const local = memory();
  const original = sample('loose');
  const work = new DraftSession(original, local);
  const from = { x: 5, y: 10 };
  const to = { x: 9, y: 10 };
  work.begin('bridge', from);
  work.move(to);
  assert.equal(inspectBoard(work.board).canCut, true);
  assert.equal(local.getItem(STORAGE_KEY), null);
  work.cancel();
  assert.equal(work.board, original);
  work.begin('bridge', from);
  work.move(to);
  work.finish();
  assert.deepEqual(restoreBoard(local, original).board.rows, sample('bridged').rows);
  work.undo();
  assert.equal(work.board, original);
  work.redo();
  assert.equal(inspectBoard(work.board).gapCount, 5);
  work.undo();
  work.begin('paper', from);
  work.finish();
  assert.equal(work.canRedo, false);
});

test('an invalid replacement keeps the current draft and exported text is escaped', () => {
  const local = memory();
  const original = sample('bridged');
  const work = new DraftSession(original, local);
  const invalid = { ...original, rows: ['o' + original.rows[0].slice(1), ...original.rows.slice(1)] };
  assert.throws(() => work.replace(invalid), /外圈/);
  assert.equal(work.board, original);
  assert.deepEqual(readBoard(JSON.parse(serialiseBoard(original))), original);
  const renamed = readBoard({ ...original, title: '试稿 <新> & 旧' });
  assert.match(buildArtifact(renamed, 'proof'), /<title>试稿 &lt;新&gt; &amp; 旧<\/title>/);
});

test('leaving the sheet interrupts interpolation and a blocked store still permits export', () => {
  const original = emptyBoard();
  const brokenStore = { setItem() { throw new Error('quota'); } };
  const work = new DraftSession(original, brokenStore);
  work.begin('ink', { x: 3, y: 4 });
  work.move(null);
  work.move({ x: 7, y: 4 });
  work.finish();
  assert.equal(work.board.rows[4].slice(3, 8), 'o...o');
  assert.match(work.notice, /无法暂存/);
  assert.match(buildArtifact(work.board, 'cut'), /id="openings"/);
});
