import { BRIDGE, INK, PAPER, hasCell, isRim, readBoard } from '../model/board.js';

export const BRUSHES = Object.freeze(['ink', 'paper', 'bridge', 'release']);

function paintCell(cell, tool) {
  switch (tool) {
    case 'ink': return INK;
    case 'paper': return PAPER;
    case 'bridge': return cell === INK ? BRIDGE : cell;
    case 'release': return cell === BRIDGE ? INK : cell;
    default: throw new Error('未知画笔。');
  }
}

export function* strokeCells(from, to) {
  let { x, y } = from;
  const dx = Math.abs(to.x - x);
  const dy = -Math.abs(to.y - y);
  const sx = x < to.x ? 1 : -1;
  const sy = y < to.y ? 1 : -1;
  let error = dx + dy;
  while (true) {
    yield { x, y };
    if (x === to.x && y === to.y) return;
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x += sx;
    }
    if (doubled <= dx) {
      error += dx;
      y += sy;
    }
  }
}

export function applySegment(board, tool, from, to = from) {
  if (!hasCell(board, from.x, from.y) || !hasCell(board, to.x, to.y)) return board;
  const changes = new Map();
  for (const { x, y } of strokeCells(from, to)) {
    if (isRim(board.width, board.height, x, y)) continue;
    const original = board.rows[y][x];
    const next = paintCell(original, tool);
    if (next === original) continue;
    if (!changes.has(y)) changes.set(y, [...board.rows[y]]);
    changes.get(y)[x] = next;
  }
  if (changes.size === 0) return board;
  const rows = [...board.rows];
  for (const [y, cells] of changes) rows[y] = cells.join('');
  return readBoard({ ...board, rows });
}
