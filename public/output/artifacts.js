import { inspectBoard } from '../analysis/inspection.js';
import { boardMm } from '../model/board.js';
import { contours, pathData } from './contours.js';

function escapeXml(text) {
  return text.replace(/[<>&"']/g, char => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
  })[char]);
}

export function pathsFor(board, report = inspectBoard(board)) {
  const { width, height } = board;
  const detached = new Uint8Array(width * height);
  for (const region of report.islands) {
    for (const index of region.cells) detached[index] = 1;
  }
  const vectors = mask => pathData(contours(mask, width, height));
  return { opening: vectors(report.opening), gaps: vectors(report.gaps), islands: vectors(detached) };
}

export function buildArtifact(board, mode) {
  if (mode !== 'cut' && mode !== 'proof') throw new Error('无法识别纸样类型。');
  const report = inspectBoard(board);
  if (mode === 'cut' && !report.canCut) {
    throw new Error(report.islands.length ? '还有悬空纸片，无法发放裁版。' : '请先画出开口。');
  }
  const paths = pathsFor(board, report);
  const mm = boardMm(board);
  const base = '<path id="openings" fill="#172a22" fill-rule="evenodd" d="' + paths.opening + '"/>';
  const layers = mode === 'proof' ? [
    '<rect width="' + board.width + '" height="' + board.height + '" fill="#f4efe4"/>',
    base,
    '<path id="ink-gaps" fill="#dfaa45" fill-rule="evenodd" d="' + paths.gaps + '"/>',
    '<path id="detached-paper" fill="#d27276" fill-rule="evenodd" d="' + paths.islands + '"/>'
  ] : [base];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + mm.width + 'mm" height="' +
      mm.height + 'mm" viewBox="0 0 ' + board.width + ' ' + board.height + '">',
    '<title>' + escapeXml(board.title) + '</title>',
    ...layers,
    '</svg>',
    ''
  ].join('\n');
}
