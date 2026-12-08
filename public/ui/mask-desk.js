import { boardMm } from '../model/board.js';
import {
  MASK_COLORS,
  MASK_IDS,
  MASK_LABELS,
  cloneMaskSet,
  defaultMaskSet,
  describeViolation,
  planTrial,
  readMaskSet,
  rasterFromCells,
  serialiseMaskSet,
  assertMaskSetReleasable,
} from '../model/masks.js';
import {
  buildMaskContourSVG,
  buildMaskSetSVG,
  cellRectPath,
} from '../output/mask-artifacts.js';
import { contours, pathData } from '../output/contours.js';
import { clientCell } from './board-view.js';

const STORAGE_KEY = 'stencilgap.masks.v1';
const TOOL_HINTS = {
  a: '遮片 A 涂盖：在「当次遮片试刷」图上拖动，把格子划入 A 片；A 可用上方开关单独启用或停用。',
  b: '遮片 B 涂盖：在图上拖动，把格子划入 B 片；B 可用上方开关单独启用或停用。',
  required: '必印格标记：点格子切换必印，拖动可连续标记。必印格一旦被启用遮片盖住，遮片组发放会被拦下。',
  erase: '擦除：在图上拖动，移除经过格子上的两片遮片与必印标记。',
};

function downloadText(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileBase(board) {
  return board.title.replace(/[^\p{L}\p{N}_-]/gu, '-').slice(0, 64) || 'stencilgap';
}

export class MaskDesk {
  #svg;
  #root;
  #storage;
  #showTrial;
  #formatNumber = new Intl.NumberFormat('zh-Hans', { maximumFractionDigits: 2 });

  #board = null;
  #view = 'design';
  #signature = '';
  #set = null;
  #plan = null;
  #tool = 'a';
  #drag = null;
  #cursor = null;
  #locate = null;
  #notice = '';
  #elements = {};

  constructor({ svg, root, storage, showTrial }) {
    this.#svg = svg;
    this.#root = root;
    this.#storage = storage;
    this.#showTrial = showTrial;
    this.#cacheElements();
    this.#wireControls();
    this.#wireCanvas();
  }

  #byId(id) {
    return document.getElementById(id);
  }

  #cacheElements() {
    const ids = [
      'maskBinding', 'maskEnableA', 'maskEnableB', 'maskStateA', 'maskStateB',
      'maskMetaA', 'maskMetaB', 'maskExportA', 'maskExportB', 'maskTools', 'maskHint',
      'maskStatOpen', 'maskStatCovered', 'maskStatOverlap', 'maskStatExposed',
      'maskStatNonOpen', 'maskGate', 'maskGateText', 'maskViolations', 'issueMasks',
      'maskSaveJson', 'maskImportJson', 'maskFileInput', 'maskReset', 'maskNotice',
      'maskLayers', 'maskBlocked', 'maskOverlapLayer', 'maskA', 'maskB',
      'maskRequired', 'maskViolation', 'maskLocate', 'maskCursor',
    ];
    for (const id of ids) this.#elements[id] = this.#byId(id);
  }

  #signatureFor(board) {
    return board.width + 'x' + board.height + '@' + board.pitchMm;
  }

  #loadSet(board) {
    let next = null;
    try {
      const raw = this.#storage.getItem(STORAGE_KEY);
      if (raw) {
        const envelope = JSON.parse(raw);
        if (envelope && envelope.signature === this.#signature && envelope.set) {
          next = readMaskSet(envelope.set, board);
        }
      }
    } catch {
      next = null;
    }
    this.#set = next ? cloneMaskSet(next) : defaultMaskSet(board);
    this.#persist();
  }

  #persist() {
    if (!this.#set || !this.#board) return;
    try {
      this.#storage.setItem(STORAGE_KEY, JSON.stringify({
        signature: this.#signature,
        format: this.#set.format,
        set: this.#set,
      }));
    } catch {
      this.#notice = '本机无法暂存遮片配置，请下载遮片组 JSON。';
    }
  }

  // 由主工作台每次 render 调用；board 身份/纸幅变化时重新载入对应遮片组。
  sync(board, view) {
    const signature = this.#signatureFor(board);
    if (signature !== this.#signature) {
      this.#signature = signature;
      this.#board = board;
      this.#cursor = null;
      this.#locate = null;
      this.#loadSet(board);
    } else {
      this.#board = board;
    }
    this.#view = view;
    this.refresh();
  }

  selectTool(tool) {
    if (!TOOL_HINTS[tool]) return;
    this.#tool = tool;
    this.#showTrial();
    this.refresh();
  }

  refresh() {
    if (!this.#board || !this.#set) return;
    this.#plan = planTrial(this.#board, this.#set);
    this.#renderPanel();
    this.#renderLayers();
  }

  #renderPanel() {
    const board = this.#board;
    const plan = this.#plan;
    const mm = boardMm(board);
    const e = this.#elements;
    const fmt = value => this.#formatNumber.format(value);

    e.maskBinding.textContent = '原纸幅 ' + mm.width + ' × ' + mm.height + ' mm · ' +
      board.width + ' × ' + board.height + ' 格 · 每格 ' + board.pitchMm +
      ' mm，与裁版同一比例。';

    for (const id of MASK_IDS) {
      const mask = this.#set.masks.find(item => item.id === id);
      e['maskEnable' + id.toUpperCase()].checked = mask.enabled;
      e['maskState' + id.toUpperCase()].textContent = mask.enabled ? '已启用 · 参与本次试刷' : '已停用 · 本次不遮盖';
      e['maskState' + id.toUpperCase()].dataset.enabled = String(mask.enabled);
      const piece = plan.pieces[id];
      e['maskMeta' + id.toUpperCase()].textContent =
        mask.name + '轮廓 ' + piece.cellCount + ' 格 · 其中盖住开口 ' + piece.openingCount +
        ' 格（压纸 ' + piece.paperCount + '、压桥 ' + piece.bridgeCount + ' 不计开口）';
      e['maskExport' + id.toUpperCase()].disabled = piece.cellCount === 0;
    }

    e.maskStatOpen.textContent = plan.originalOpeningCount + ' 格 · ' + fmt(plan.openingMm2) + ' mm²';
    e.maskStatCovered.textContent = plan.coveredOpeningCount + ' 格 · ' + fmt(plan.coveredOpeningMm2) + ' mm²';
    e.maskStatOverlap.textContent = plan.overlapOpeningCount + ' 格（重叠只计一次）';
    e.maskStatExposed.textContent = plan.exposedOpeningCount + ' 格 · ' + fmt(plan.exposedOpeningMm2) + ' mm²';
    e.maskStatNonOpen.textContent = '纸 ' + plan.maskedPaperCount + ' 格 / 桥 ' + plan.maskedBridgeCount + ' 格';

    for (const button of e.maskTools.querySelectorAll('[data-mask-tool]')) {
      button.setAttribute('aria-pressed', String(button.dataset.maskTool === this.#tool));
    }
    e.maskHint.textContent = TOOL_HINTS[this.#tool];

    e.maskGate.dataset.state = plan.ok ? 'ok' : 'blocked';
    e.maskViolations.replaceChildren();
    if (plan.ok) {
      e.maskGateText.textContent = plan.requiredCount
        ? '必印格均未被启用遮片盖住，这组遮片可以发放。'
        : '尚未标记必印格；当前遮盖不触发发放拦截。可在图上用「必印格」工具标记。';
    } else {
      e.maskGateText.textContent = '发现 ' + plan.violations.length +
        ' 个必印格被盖，修正前停发这组遮片：';
      for (const violation of plan.violations) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'mask-violation-item';
        button.dataset.violationIndex = String(violation.index);
        const position = document.createElement('span');
        position.className = 'mask-violation-pos';
        position.textContent = '第 ' + violation.row + ' 行第 ' + violation.col + ' 列';
        const blockers = document.createElement('span');
        blockers.className = 'mask-violation-blockers';
        blockers.textContent = '被 ' + violation.maskNames.join('、') + ' 挡住 · 点击定位';
        button.append(position, blockers);
        e.maskViolations.append(button);
      }
    }
    e.issueMasks.disabled = !plan.ok;
    e.maskNotice.textContent = this.#notice;
  }

  #setPath(id, d) {
    const element = this.#elements[id];
    if (element) element.setAttribute('d', d);
  }

  #renderLayers() {
    const board = this.#board;
    const plan = this.#plan;
    const e = this.#elements;
    if (!board || !plan) return;
    const W = board.width;
    const H = board.height;
    e.maskLayers.setAttribute('visibility', this.#view === 'trial' ? 'visible' : 'hidden');

    this.#setPath('maskBlocked', pathData(contours(plan.coveredOpening, W, H)));
    this.#setPath('maskOverlapLayer',
      pathData(contours(rasterFromCells(plan.overlapCells, W * H), W, H)));

    for (const id of MASK_IDS) {
      const mask = this.#set.masks.find(item => item.id === id);
      const element = e['mask' + id.toUpperCase()];
      element.setAttribute('d', pathData(contours(rasterFromCells(mask.cells, W * H), W, H)));
      const color = MASK_COLORS[id];
      if (mask.enabled) {
        element.setAttribute('fill', color.fill);
        element.setAttribute('fill-opacity', '0.20');
        element.setAttribute('stroke', color.stroke);
        element.setAttribute('stroke-width', '0.14');
        element.removeAttribute('stroke-dasharray');
      } else {
        element.setAttribute('fill', 'none');
        element.setAttribute('stroke', '#8f958b');
        element.setAttribute('stroke-width', '0.11');
        element.setAttribute('stroke-dasharray', '0.32 0.22');
      }
    }

    this.#setPath('maskRequired', cellRectPath(this.#set.required, W));
    this.#setPath('maskViolation', cellRectPath(plan.violations.map(v => v.index), W));

    if (this.#locate) {
      e.maskLocate.setAttribute('x', String(this.#locate.x));
      e.maskLocate.setAttribute('y', String(this.#locate.y));
      e.maskLocate.setAttribute('visibility', 'visible');
    } else {
      e.maskLocate.setAttribute('visibility', 'hidden');
    }
    if (this.#cursor && this.#view === 'trial') {
      e.maskCursor.setAttribute('x', String(this.#cursor.x));
      e.maskCursor.setAttribute('y', String(this.#cursor.y));
      e.maskCursor.setAttribute('visibility', 'visible');
    } else {
      e.maskCursor.setAttribute('visibility', 'hidden');
    }
  }

  #commit() {
    this.#persist();
    this.refresh();
  }

  #paintAt(cell, { toggleRequired = false } = {}) {
    const W = this.#board.width;
    const index = cell.y * W + cell.x;
    if (this.#tool === 'a' || this.#tool === 'b') {
      const mask = this.#set.masks.find(item => item.id === this.#tool);
      if (!mask.cells.includes(index)) mask.cells.push(index);
    } else if (this.#tool === 'erase') {
      for (const mask of this.#set.masks) {
        mask.cells = mask.cells.filter(value => value !== index);
      }
      this.#set.required = this.#set.required.filter(value => value !== index);
    } else if (this.#tool === 'required') {
      const has = this.#set.required.includes(index);
      if (toggleRequired) {
        this.#set.required = has
          ? this.#set.required.filter(value => value !== index)
          : [...this.#set.required, index];
      } else if (!has) {
        this.#set.required.push(index);
      }
    }
  }

  #wireControls() {
    for (const id of MASK_IDS) {
      this.#elements['maskEnable' + id.toUpperCase()].addEventListener('change', event => {
        const mask = this.#set.masks.find(item => item.id === id);
        mask.enabled = event.target.checked;
        this.#notice = '';
        this.#commit();
      });
      this.#elements['maskExport' + id.toUpperCase()].addEventListener('click', () => {
        this.#exportContour(id);
      });
    }

    this.#elements.maskTools.addEventListener('click', event => {
      const button = event.target.closest('[data-mask-tool]');
      if (button) this.selectTool(button.dataset.maskTool);
    });

    this.#elements.maskViolations.addEventListener('click', event => {
      const button = event.target.closest('[data-violation-index]');
      if (!button) return;
      const index = Number(button.dataset.violationIndex);
      const W = this.#board.width;
      this.#locate = { x: index % W, y: Math.floor(index / W) };
      this.#showTrial();
      this.refresh();
      if (window.innerWidth <= 760) {
        this.#svg.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });

    this.#elements.issueMasks.addEventListener('click', () => {
      try {
        assertMaskSetReleasable(this.#board, this.#set);
        const svg = buildMaskSetSVG(this.#board, this.#set, this.#plan);
        downloadText(fileBase(this.#board) + '-mask-set.svg', svg, 'image/svg+xml');
        this.#notice = '已发放这组遮片 SVG：两片轮廓按原纸幅坐标与比例排好。';
      } catch (error) {
        this.#notice = error instanceof Error ? error.message : '遮片组暂不能发放。';
      }
      this.refresh();
    });

    this.#elements.maskSaveJson.addEventListener('click', () => {
      try {
        downloadText(fileBase(this.#board) + '-masks.json', serialiseMaskSet(this.#set), 'application/json');
        this.#notice = '已下载遮片组配置 JSON。';
      } catch (error) {
        this.#notice = error.message;
      }
      this.refresh();
    });

    this.#elements.maskImportJson.addEventListener('click', () => {
      this.#elements.maskFileInput.click();
    });
    this.#elements.maskFileInput.addEventListener('change', async event => {
      const [file] = event.target.files;
      event.target.value = '';
      if (!file) return;
      try {
        if (file.size > 64 * 1024) throw new Error('遮片 JSON 不可超过 64 KiB。');
        const parsed = JSON.parse(await file.text());
        const candidate = parsed && parsed.set ? parsed.set : parsed;
        this.#set = cloneMaskSet(readMaskSet(candidate, this.#board));
        this.#locate = null;
        this.#commit();
        this.#notice = '已导入遮片组配置，两片可分别启用。';
        this.refresh();
      } catch (error) {
        this.#notice = error instanceof SyntaxError ? '遮片文件不是有效的 JSON。' : error.message;
        this.refresh();
      }
    });

    this.#elements.maskReset.addEventListener('click', () => {
      this.#set = defaultMaskSet(this.#board);
      this.#locate = null;
      this.#notice = '已恢复默认两片遮片与示例必印格。';
      this.#commit();
    });
  }

  #exportContour(id) {
    const mask = this.#set.masks.find(item => item.id === id);
    try {
      const svg = buildMaskContourSVG(this.#board, mask);
      downloadText(fileBase(this.#board) + '-mask-' + id + '.svg', svg, 'image/svg+xml');
      this.#notice = mask.name + '的等比例轮廓 SVG 已下载（按原格距毫米尺寸）。';
    } catch (error) {
      this.#notice = error.message;
    }
    this.refresh();
  }

  #wireCanvas() {
    this.#svg.addEventListener('pointerdown', event => {
      if (this.#view !== 'trial' || this.#drag || !event.isPrimary || event.button !== 0) return;
      const cell = clientCell(this.#svg, this.#board, event.clientX, event.clientY);
      if (!cell) return;
      event.preventDefault();
      this.#svg.setPointerCapture(event.pointerId);
      this.#drag = { id: event.pointerId };
      this.#cursor = cell;
      this.#locate = null;
      this.#paintAt(cell, { toggleRequired: this.#tool === 'required' });
      this.#commit();
    });

    this.#svg.addEventListener('pointermove', event => {
      if (!this.#drag || event.pointerId !== this.#drag.id) return;
      const cell = clientCell(this.#svg, this.#board, event.clientX, event.clientY);
      this.#cursor = cell;
      if (cell) this.#paintAt(cell);
      this.#commit();
    });

    const finish = event => {
      if (!this.#drag || event.pointerId !== this.#drag.id) return;
      if (event.type === 'pointerup') {
        const cell = clientCell(this.#svg, this.#board, event.clientX, event.clientY);
        if (cell) this.#paintAt(cell);
      }
      this.#drag = null;
      if (this.#svg.hasPointerCapture(event.pointerId)) {
        this.#svg.releasePointerCapture(event.pointerId);
      }
      this.#persist();
      this.refresh();
    };
    this.#svg.addEventListener('pointerup', finish);
    this.#svg.addEventListener('pointercancel', finish);
    this.#svg.addEventListener('lostpointercapture', event => {
      if (this.#drag && event.pointerId === this.#drag.id) {
        this.#drag = null;
        this.refresh();
      }
    });

    this.#svg.addEventListener('keydown', event => {
      if (this.#view !== 'trial') return;
      const deltas = {
        ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
      };
      if (deltas[event.key]) {
        event.preventDefault();
        this.#cursor ??= { x: 1, y: 1 };
        const [dx, dy] = deltas[event.key];
        this.#cursor = {
          x: Math.max(0, Math.min(this.#board.width - 1, this.#cursor.x + dx)),
          y: Math.max(0, Math.min(this.#board.height - 1, this.#cursor.y + dy)),
        };
        this.#renderLayers();
        return;
      }
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (event.repeat) return;
        this.#cursor ??= { x: 1, y: 1 };
        this.#paintAt(this.#cursor, { toggleRequired: this.#tool === 'required' });
        this.#commit();
      }
    });
  }
}

export { describeViolation };
