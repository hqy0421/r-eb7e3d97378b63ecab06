import { boardMm } from '../model/board.js';
import {
  MASK_COLORS,
  MASK_LABELS,
  cellBounds,
  planTrial,
  rasterFromCells,
} from '../model/masks.js';
import { contours, pathData } from './contours.js';
import { pathsFor } from './artifacts.js';

function xmlEscape(text) {
  return String(text).replace(/[<>&"']/g, char => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  })[char]);
}

function number(value) {
  return Math.round(value * 1000) / 1000;
}

// 每格一个单位矩形，用于必印格/定位等高亮。
export function cellRectPath(cells, width) {
  return cells.map(index => {
    const x = index % width;
    const y = Math.floor(index / width);
    return 'M' + x + ' ' + y + 'h1v1h-1Z';
  }).join(' ');
}

function outlineD(mask, width, height) {
  const raster = rasterFromCells(mask.cells, width * height);
  return pathData(contours(raster, width, height));
}

// 单片遮片的等比例轮廓：SVG 用户单位与格稿一致（1 单位 = pitchMm mm），
// width/height 直接写成片幅的真实毫米，可按 100% 比例送切。
export function buildMaskContourSVG(board, mask) {
  const { width: W, height: H, pitchMm } = board;
  const label = mask.name || MASK_LABELS[mask.id] || '遮片';
  if (!mask.cells.length) {
    throw new Error(label + '还没有轮廓，请先在当次试刷图上涂盖。');
  }
  const d = outlineD(mask, W, H);
  const bounds = cellBounds(mask.cells, W);
  const pieceWidthMm = number(bounds.width * pitchMm);
  const pieceHeightMm = number(bounds.height * pitchMm);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + pieceWidthMm + 'mm" height="' +
      pieceHeightMm + 'mm" viewBox="0 0 ' + bounds.width + ' ' + bounds.height + '"',
    ' data-mask-id="' + xmlEscape(mask.id) + '" data-pitch-mm="' + pitchMm + '">',
    '<title>' + xmlEscape(label) + ' · 等比例轮廓（' + pieceWidthMm + ' × ' + pieceHeightMm + ' mm）</title>',
    '<desc>原纸幅每格 ' + pitchMm + ' mm；本图 viewBox 1 单位等于 ' + pitchMm +
      ' mm，轮廓按原稿格边 tracing，导出与裁版同比例。</desc>',
    '<g transform="translate(' + (-bounds.minX) + ' ' + (-bounds.minY) + ')">',
    '<path id="mask-contour" data-mask-id="' + xmlEscape(mask.id) +
      '" d="' + d + '" fill="none" stroke="#18241d" stroke-width="' + number(0.12) +
      '" stroke-linejoin="round" stroke-linecap="round"/>',
    '</g>',
    '</svg>',
    '',
  ].join('\n');
}

function maskGroup(board, mask) {
  const { width: W, height: H } = board;
  const d = outlineD(mask, W, H);
  const color = MASK_COLORS[mask.id] ?? { fill: '#555555', stroke: '#333333' };
  const bounds = cellBounds(mask.cells, W);
  const labelY = Math.max(0.75, bounds.minY - 0.28);
  const labelX = Math.min(Math.max(0.2, bounds.minX), W - 6);
  const title = xmlEscape(mask.name || MASK_LABELS[mask.id] || '遮片');
  if (!mask.enabled) {
    return [
      '<g data-mask-id="' + xmlEscape(mask.id) + '" data-enabled="false">',
      '<path d="' + d + '" fill="none" stroke="#8f958b" stroke-width="0.11"',
      ' stroke-dasharray="0.34 0.22" stroke-linejoin="round"/>',
      '<text x="' + number(labelX) + '" y="' + number(labelY) + '" font-size="0.82"',
      ' fill="#6d746a" font-family="sans-serif">' + title + '（本次未启用）</text>',
      '</g>',
    ].join('');
  }
  return [
    '<g data-mask-id="' + xmlEscape(mask.id) + '" data-enabled="true">',
    '<path d="' + d + '" fill="' + color.fill + '" fill-opacity="0.2" stroke="' + color.stroke +
      '" stroke-width="0.15" stroke-linejoin="round" fill-rule="evenodd"/>',
    '<text x="' + number(labelX) + '" y="' + number(labelY) + '" font-size="0.82"',
    ' font-weight="700" fill="' + color.stroke + '" font-family="sans-serif">' + title + '（启用）</text>',
    '</g>',
  ].join('');
}

// 遮片组发放图：保持原纸幅毫米尺寸与格稿 viewBox，两片轮廓按真实坐标叠在原稿上。
export function buildMaskSetSVG(board, set, plan = planTrial(board, set)) {
  const mm = boardMm(board);
  const paths = pathsFor(board);
  const requiredD = cellRectPath(set.required, board.width);
  const violationD = cellRectPath(plan.violations.map(v => v.index), board.width);
  const caption = '原纸幅 ' + mm.width + ' × ' + mm.height + ' mm · ' + board.width +
    ' × ' + board.height + ' 格 · 每格 ' + board.pitchMm + ' mm · 遮片组发放图';
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + mm.width + 'mm" height="' +
      mm.height + 'mm" viewBox="0 0 ' + board.width + ' ' + board.height + '"',
    ' data-mask-format="' + xmlEscape(set.format) + '">',
    '<title>' + xmlEscape(board.title) + ' · 遮片组发放图</title>',
    '<desc>' + xmlEscape(caption) + ' 重叠遮盖的开口只计一次；遮片压纸或桥不改变原稿开口量。</desc>',
    '<rect width="' + board.width + '" height="' + board.height + '" fill="#fff9e9"/>',
    '<path id="original-openings" d="' + paths.opening + '" fill="#23473a" fill-rule="evenodd" opacity="0.28"/>',
    ...set.masks.map(mask => maskGroup(board, mask)),
  ];
  if (requiredD) {
    lines.push('<path id="must-print-cells" d="' + requiredD + '" fill="none" stroke="#b45309" ' +
      'stroke-width="0.16" stroke-dasharray="0.34 0.22"/>');
  }
  if (violationD) {
    lines.push('<path id="blocked-must-print" d="' + violationD + '" fill="#a62930" fill-opacity="0.18" ' +
      'stroke="#a62930" stroke-width="0.24"/>');
  }
  lines.push(
    '<text x="0.4" y="' + number(board.height - 0.32) + '" font-size="0.62" fill="#526158" ' +
      'font-family="sans-serif">' + xmlEscape(caption) + '</text>',
    '</svg>',
    ''
  );
  return lines.join('\n');
}
