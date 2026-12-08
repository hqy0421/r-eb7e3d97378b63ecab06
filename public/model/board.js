export const PAPER = '.';
export const INK = 'o';
export const BRIDGE = 'b';
export const FORMAT = 'stencilgap/1';
export const MAX_EDGE = 96;
const MIN_EDGE = 5;
const CELL_ROW = /^[.ob]+$/;

export function isRim(width, height, x, y) {
  return x === 0 || y === 0 || x === width - 1 || y === height - 1;
}

export function hasCell(board, x, y) {
  return Number.isInteger(x) && Number.isInteger(y) &&
    x >= 0 && y >= 0 && x < board.width && y < board.height;
}

export function neighbourIndices(index, width, height) {
  const x = index % width;
  const y = Math.floor(index / width);
  const adjacent = [];
  if (x > 0) adjacent.push(index - 1);
  if (x < width - 1) adjacent.push(index + 1);
  if (y > 0) adjacent.push(index - width);
  if (y < height - 1) adjacent.push(index + width);
  return adjacent;
}

export function readBoard(value) {
  if (!value || value.format !== FORMAT) throw new Error('无法识别稿件格式。');
  const { title, pitchMm, rows } = value;
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 64) {
    throw new Error('稿件名称须为 1 至 64 个字符。');
  }
  if (!Number.isFinite(pitchMm) || pitchMm < 0.25 || pitchMm > 20 ||
      Math.round(pitchMm * 100) / 100 !== pitchMm) {
    throw new Error('格距须在 0.25 至 20 mm 之间，最多两位小数。');
  }
  if (!Array.isArray(rows) || rows.length < MIN_EDGE || rows.length > MAX_EDGE ||
      typeof rows[0] !== 'string') throw new Error('稿件网格高度无效。');
  const height = rows.length;
  const width = rows[0].length;
  if (width < MIN_EDGE || width > MAX_EDGE || rows.some(row =>
    typeof row !== 'string' || row.length !== width || !CELL_ROW.test(row)
  )) throw new Error('网格须为 5 至 96 格的矩形，只能使用 .、o、b。');
  if (rows.some((row, y) => [...row].some((cell, x) =>
    cell !== PAPER && isRim(width, height, x, y)
  ))) throw new Error('外圈必须全部保留为模板纸。');
  return Object.freeze({
    format: FORMAT, title: title.trim(), pitchMm, width, height,
    rows: Object.freeze([...rows])
  });
}

export function emptyBoard(title = '空白稿', width = 24, height = 18, pitchMm = 2) {
  if (![width, height].every(n => Number.isInteger(n) && n >= MIN_EDGE && n <= MAX_EDGE)) {
    throw new Error('纸幅每边须为 5 至 96 格。');
  }
  return readBoard({ format: FORMAT, title, pitchMm, rows: Array(height).fill(PAPER.repeat(width)) });
}

export function serialiseBoard({ format, title, pitchMm, rows }) {
  return JSON.stringify({ format, title, pitchMm, rows }, null, 2) + '\n';
}

export function boardMm(board) {
  return {
    width: Math.round(board.width * board.pitchMm * 100) / 100,
    height: Math.round(board.height * board.pitchMm * 100) / 100
  };
}
