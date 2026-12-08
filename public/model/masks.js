import { BRIDGE, PAPER, boardMm } from './board.js';
import { inspectBoard } from '../analysis/inspection.js';

// 两片可拆遮片的稳定标识。顺序即界面与冲突报告中的顺序。
export const MASK_FORMAT = 'stencilgap.masks/1';
export const MASK_IDS = Object.freeze(['a', 'b']);
export const MASK_LABELS = Object.freeze({ a: '遮片 A', b: '遮片 B' });
export const MASK_COLORS = Object.freeze({
  a: Object.freeze({ fill: '#2f6fb3', stroke: '#1d5baf' }),
  b: Object.freeze({ fill: '#0e8a7d', stroke: '#0a6b61' }),
});

const round2 = value => Math.round(value * 100) / 100;

export function rasterFromCells(cells, total) {
  const raster = new Uint8Array(total);
  for (const index of cells) raster[index] = 1;
  return raster;
}

export function cellBounds(cells, width) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const index of cells) {
    const x = index % width;
    const y = Math.floor(index / width);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!cells.length) return { minX: 0, minY: 0, maxX: -1, maxY: -1, width: 0, height: 0 };
  return { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function normalizeCells(value, board, label) {
  if (!Array.isArray(value)) throw new Error(label + '的格子集合无效。');
  const total = board ? board.width * board.height : Number.MAX_SAFE_INTEGER;
  const seen = new Set();
  const cells = [];
  for (const raw of value) {
    if (!Number.isSafeInteger(raw) || raw < 0 || raw >= total) {
      throw new Error(label + '包含超出原纸幅的格号。');
    }
    if (!seen.has(raw)) {
      seen.add(raw);
      cells.push(raw);
    }
  }
  return Object.freeze(cells.sort((left, right) => left - right));
}

function normalizeMask(raw, id, board) {
  if (!raw || typeof raw !== 'object') throw new Error('遮片 ' + MASK_LABELS[id] + ' 数据无效。');
  const name = typeof raw.name === 'string' && raw.name.trim()
    ? raw.name.trim().slice(0, 24)
    : MASK_LABELS[id];
  if (typeof raw.enabled !== 'boolean') {
    throw new Error('遮片 ' + MASK_LABELS[id] + ' 的启用状态必须是布尔值。');
  }
  return Object.freeze({
    id,
    name,
    enabled: raw.enabled,
    cells: normalizeCells(raw.cells, board, MASK_LABELS[id]),
  });
}

// 校验遮片组。board 在场时格号必须落在原纸幅内；返回冻结的规范化副本。
export function readMaskSet(value, board = null) {
  if (!value || value.format !== MASK_FORMAT) {
    throw new Error('无法识别遮片组格式（应为 ' + MASK_FORMAT + '）。');
  }
  if (!Array.isArray(value.masks) || value.masks.length !== MASK_IDS.length) {
    throw new Error('遮片组必须恰好包含两片遮片。');
  }
  const byId = new Map();
  for (const raw of value.masks) {
    if (!raw || !MASK_IDS.includes(raw.id) || byId.has(raw.id)) {
      throw new Error('遮片标识只能是 a、b 且不可重复。');
    }
    byId.set(raw.id, raw);
  }
  const masks = Object.freeze(MASK_IDS.map(id => normalizeMask(byId.get(id), id, board)));
  const required = Object.freeze(normalizeCells(value.required ?? [], board, '必印格'));
  return Object.freeze({ format: MASK_FORMAT, masks, required });
}

export function serialiseMaskSet(set) {
  return JSON.stringify(readMaskSet(set), null, 2) + '\n';
}

export function cloneMaskSet(set) {
  return {
    format: MASK_FORMAT,
    required: [...set.required],
    masks: set.masks.map(mask => ({ ...mask, cells: [...mask.cells] })),
  };
}

function rectCells(x, y, width, height, boardWidth, boardHeight) {
  const w = Math.max(1, Math.min(width, boardWidth));
  const h = Math.max(1, Math.min(height, boardHeight));
  const rx = Math.max(0, Math.min(x, boardWidth - w));
  const ry = Math.max(0, Math.min(y, boardHeight - h));
  const cells = [];
  for (let y2 = ry; y2 < ry + h; y2++) {
    for (let x2 = rx; x2 < rx + w; x2++) cells.push(y2 * boardWidth + x2);
  }
  return { x: rx, y: ry, width: w, height: h, cells };
}

// 给当前原纸幅生成一组可直接试用的默认两片：两片局部重叠，且预置一个不被盖住的必印格。
export function defaultMaskSet(board) {
  const { width: W, height: H } = board;
  const pieceW = Math.max(3, Math.round(W * 0.18));
  const pieceH = Math.max(2, Math.round(H * 0.15));
  const first = rectCells(Math.round(W * 0.16), Math.round(H * 0.48), pieceW, pieceH, W, H);
  const second = rectCells(Math.round(W * 0.25), Math.round(H * 0.55), pieceW, pieceH, W, H);
  const union = new Set([...first.cells, ...second.cells]);

  const report = inspectBoard(board);
  const openings = [];
  for (let i = 0; i < report.opening.length; i++) {
    if (report.opening[i]) openings.push(i);
  }
  let required = [];
  if (openings.length) {
    const free = openings.filter(index => !union.has(index));
    const pool = free.length ? free : openings;
    let best = pool[0];
    let bestDistance = -1;
    for (const index of pool) {
      const x = index % W;
      const y = Math.floor(index / W);
      let distance = Infinity;
      for (const covered of union) {
        distance = Math.min(
          distance,
          Math.abs(x - (covered % W)) + Math.abs(y - Math.floor(covered / W))
        );
      }
      if (distance > bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    required = [best];
  }

  return {
    format: MASK_FORMAT,
    masks: [
      { id: 'a', name: MASK_LABELS.a, enabled: true, cells: first.cells },
      { id: 'b', name: MASK_LABELS.b, enabled: true, cells: second.cells },
    ],
    required,
  };
}

// 当次试刷规划：所有计数都以原稿格稿为唯一开口依据，遮片只是当次遮盖层。
export function planTrial(board, set) {
  const W = board.width;
  const H = board.height;
  const total = W * H;
  const pitch = board.pitchMm;
  const cellArea = pitch * pitch;
  const report = inspectBoard(board);
  const opening = report.opening;
  const raw = board.rows.join('');

  const rasters = {};
  const union = new Uint8Array(total);
  for (const mask of set.masks) {
    const raster = rasterFromCells(mask.cells, total);
    rasters[mask.id] = raster;
    if (mask.enabled) {
      for (let i = 0; i < total; i++) if (raster[i]) union[i] = 1;
    }
  }

  const coveredOpening = new Uint8Array(total);
  const exposedOpening = new Uint8Array(total);
  const coveredOpeningCells = [];
  for (let i = 0; i < total; i++) {
    if (!opening[i]) continue;
    if (union[i]) {
      coveredOpening[i] = 1;
      coveredOpeningCells.push(i);
    } else {
      exposedOpening[i] = 1;
    }
  }
  coveredOpeningCells.sort((left, right) => left - right);

  const pieces = {};
  for (const mask of set.masks) {
    const openingCells = [];
    const paperCells = [];
    const bridgeCells = [];
    for (const index of mask.cells) {
      if (opening[index]) openingCells.push(index);
      else if (raw[index] === BRIDGE) bridgeCells.push(index);
      else paperCells.push(index);
    }
    pieces[mask.id] = {
      id: mask.id,
      name: mask.name,
      enabled: mask.enabled,
      cellCount: mask.cells.length,
      openingCells,
      openingCount: openingCells.length,
      paperCells,
      paperCount: paperCells.length,
      bridgeCells,
      bridgeCount: bridgeCells.length,
    };
  }

  const [maskA, maskB] = set.masks;
  const overlapCells = [];
  const overlapOpeningCells = [];
  if (maskA.enabled && maskB.enabled) {
    for (let i = 0; i < total; i++) {
      if (rasters.a[i] && rasters.b[i]) {
        overlapCells.push(i);
        if (opening[i]) overlapOpeningCells.push(i);
      }
    }
  }

  const violations = [];
  for (const index of [...set.required].sort((left, right) => left - right)) {
    if (!Number.isInteger(index) || index < 0 || index >= total || !union[index]) continue;
    const blockers = set.masks
      .filter(mask => mask.enabled && rasters[mask.id][index])
      .map(mask => ({ id: mask.id, name: mask.name }));
    const x = index % W;
    const y = Math.floor(index / W);
    violations.push({
      index,
      x,
      y,
      row: y + 1,
      col: x + 1,
      mmX: round2(x * pitch),
      mmY: round2(y * pitch),
      blockers,
      masks: blockers.map(blocker => blocker.id),
      maskNames: blockers.map(blocker => blocker.name),
    });
  }

  let unionCellCount = 0;
  let maskedPaperCount = 0;
  let maskedBridgeCount = 0;
  for (let i = 0; i < total; i++) {
    if (!union[i]) continue;
    unionCellCount++;
    if (raw[i] === PAPER) maskedPaperCount++;
    else if (raw[i] === BRIDGE) maskedBridgeCount++;
  }

  const coveredOpeningCount = coveredOpeningCells.length;
  const exposedOpeningCount = report.openCount - coveredOpeningCount;
  return {
    width: W,
    height: H,
    pitchMm: pitch,
    mm: boardMm(board),
    originalOpeningCount: report.openCount,
    openingMm2: round2(report.openCount * cellArea),
    pieces,
    enabledIds: set.masks.filter(mask => mask.enabled).map(mask => mask.id),
    union,
    coveredOpening,
    exposedOpening,
    coveredOpeningCells,
    coveredOpeningCount,
    coveredOpeningMm2: round2(coveredOpeningCount * cellArea),
    exposedOpeningCount,
    exposedOpeningMm2: round2(exposedOpeningCount * cellArea),
    overlapCells,
    overlapOpeningCells,
    overlapOpeningCount: overlapOpeningCells.length,
    unionCellCount,
    maskedPaperCount,
    maskedBridgeCount,
    requiredCount: set.required.length,
    violations,
    ok: violations.length === 0,
    blocked: violations.length > 0,
  };
}

export function describeViolation(violation) {
  const position = '第 ' + violation.row + ' 行第 ' + violation.col + ' 列' +
    '（纸幅坐标 ' + violation.mmX + ' × ' + violation.mmY + ' mm）';
  const blockers = violation.maskNames.length
    ? violation.maskNames.join('、')
    : '未知遮片';
  return '必印格 ' + position + ' 被 ' + blockers + ' 挡住。';
}

export class MaskReleaseError extends Error {
  constructor(violations) {
    const detail = violations.map(describeViolation).join('');
    super('有 ' + violations.length + ' 个必印格被遮片盖住，修正前停发这组遮片。' + detail);
    this.name = 'MaskReleaseError';
    this.violations = violations;
  }
}

// 发放门禁：必印格被任何启用遮片盖住时抛出带位置和全部挡片的错误。
export function assertMaskSetReleasable(board, set) {
  const plan = planTrial(board, set);
  if (!plan.ok) throw new MaskReleaseError(plan.violations);
  return plan;
}

// 语义化别名，便于不同调用方按业务语言引用。
export const planMaskTrial = planTrial;
export const evaluateMaskSet = planTrial;
export const MaskBlockedError = MaskReleaseError;
