import { boardMm, emptyBoard, readBoard, serialiseBoard } from '../model/board.js';
import { inspectBoard } from '../analysis/inspection.js';
import { buildArtifact } from '../output/artifacts.js';
import { DraftSession, restoreBoard } from '../workspace/session.js';
import { placeBoard } from '../workspace/proof-preferences.js';
import { BoardView, clientCell } from './board-view.js';
import { MaskDesk } from './mask-desk.js';

const byId = id => document.getElementById(id);
const svg = byId('board');
const number = new Intl.NumberFormat('zh-Hans', { maximumFractionDigits: 2 });
const basename = board => board.title.replace(/[^\p{L}\p{N}_-]/gu, '-').slice(0, 64);
const samples = new Set(['loose', 'bridged', 'corner']);
const sampleUrl = key => '/samples/' + key + '.json';

const storage = {
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value)
};

async function fetchSample(key) {
  if (!samples.has(key)) throw new Error('示例不存在。');
  const response = await fetch(sampleUrl(key));
  if (!response.ok) throw new Error('示例加载失败。');
  return readBoard(await response.json());
}

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pressed(group, key, active) {
  for (const button of group.querySelectorAll('button[data-' + key + ']')) {
    button.setAttribute('aria-pressed', String(button.dataset[key] === active));
  }
}

function wire(board, initialNotice) {
  const session = new DraftSession(board, storage);
  const painter = new BoardView(svg);
  const maskDesk = new MaskDesk({
    svg,
    root: byId('maskPanel'),
    storage,
    showTrial: () => changeView('trial'),
  });
  document.querySelector('.proof-entry').addEventListener('click', () => {
    try {
      placeBoard(sessionStorage, session.board);
    } catch {
      // The proof page can still restore the native saved draft.
    }
  });
  let view = 'design';
  let tool = 'ink';
  let pointer = null;
  let cursor = null;
  let selected = null;
  let reportedBoard = null;
  let report;
  let message = initialNotice;
  let loadSequence = 0;

  function syncFields() {
    byId('nameInput').value = session.board.title;
    byId('pitchInput').value = session.board.pitchMm;
  }

  function renderIssues() {
    const container = byId('issues');
    container.replaceChildren();
    for (const [kind, regions, label] of [
      ['islands', report.islands, '悬空纸片'], ['gapRegions', report.gapRegions, '留桥缺口']
    ]) {
      regions.forEach((region, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.kind = kind;
        button.dataset.index = index;
        button.setAttribute('aria-pressed', 'false');
        button.textContent = label + ' ' + (index + 1);
        const detail = document.createElement('span');
        detail.textContent = region.cells.length + ' 格';
        button.append(detail);
        container.append(button);
      });
    }
  }

  function render() {
    const current = session.board;
    if (current !== reportedBoard) {
      reportedBoard = current;
      report = inspectBoard(current);
      renderIssues();
    }
    const mm = boardMm(current);
    byId('boardTitle').textContent = current.title;
    byId('boardSize').textContent = [
      mm.width + ' × ' + mm.height + ' mm',
      current.width + ' × ' + current.height + ' 格',
      '每格 ' + current.pitchMm + ' mm'
    ].join('  ·  ');
    byId('fileState').textContent = session.drawing ? '画笔进行中' : (session.notice ? '待备份' : '');

    const verdict = byId('verdict');
    const result = report.islands.length ? '纸片仍有悬空。沿颜料区补桥后再裁。' :
      report.canCut ? '纸料均与外框相连，可以导出裁版。' : '画出至少一格开口后可导出裁版。';
    if (verdict.textContent !== result) verdict.textContent = result;
    verdict.dataset.blocked = String(!report.canCut);
    byId('islandCount').textContent = String(report.islands.length);
    byId('coverage').textContent = report.targetCount ?
      number.format(100 * report.openCount / report.targetCount) + '%' : '—';
    byId('gapArea').textContent = number.format(report.gapCount * current.pitchMm ** 2) + ' mm²';
    byId('undo').disabled = !session.canUndo || session.drawing;
    byId('redo').disabled = !session.canRedo || session.drawing;
    byId('cutExport').disabled = !report.canCut || session.drawing;
    byId('proofExport').disabled = session.drawing;
    byId('saveDraft').disabled = session.drawing;
    byId('notice').textContent = message || session.notice;
    pressed(byId('views'), 'view', view);
    pressed(byId('brushes'), 'tool', tool);
    const location = cursor ? '行 ' + (cursor.y + 1) + '，列 ' + (cursor.x + 1) + '。' : '';
    const viewHint = view === 'design'
      ? '滑动连续绘制。键盘用方向键移格、空格落笔。'
      : view === 'trial'
        ? '按原纸幅查看当次试刷：用右侧遮片工具在图上涂盖两片或标记必印格。'
        : '切换到设计视图可绘制。';
    byId('boardHint').textContent = location + viewHint;
    painter.draw(current, report, view, selected ? report[selected.kind][selected.index] : null, cursor);
    for (const button of byId('issues').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(
        selected?.kind === button.dataset.kind && selected.index === Number(button.dataset.index)
      ));
    }
    maskDesk.sync(current, view);
  }

  function clearStroke(commit = false) {
    const captured = pointer;
    pointer = null;
    if (commit) session.finish();
    else session.cancel();
    if (captured !== null && svg.hasPointerCapture(captured)) svg.releasePointerCapture(captured);
  }

  function beforeMutation() {
    loadSequence++;
    message = '';
    selected = null;
  }

  function changeView(next) {
    clearStroke();
    view = next;
    if (view !== 'design') cursor = null;
    render();
  }

  svg.addEventListener('pointerdown', event => {
    if (view !== 'design' || pointer !== null || !event.isPrimary || event.button !== 0) return;
    const cell = clientCell(svg, session.board, event.clientX, event.clientY);
    if (!cell) return;
    event.preventDefault();
    beforeMutation();
    pointer = event.pointerId;
    cursor = cell;
    svg.setPointerCapture(pointer);
    session.begin(tool, cell);
    render();
  });
  svg.addEventListener('pointermove', event => {
    if (pointer !== event.pointerId) return;
    const cell = clientCell(svg, session.board, event.clientX, event.clientY);
    cursor = cell;
    session.move(cell);
    render();
  });
  svg.addEventListener('pointerup', event => {
    if (pointer !== event.pointerId) return;
    session.move(clientCell(svg, session.board, event.clientX, event.clientY));
    clearStroke(true);
    render();
  });
  for (const name of ['pointercancel', 'lostpointercapture']) {
    svg.addEventListener(name, event => {
      if (pointer !== event.pointerId) return;
      clearStroke();
      render();
    });
  }
  svg.addEventListener('focus', () => {
    if (view === 'design' && !cursor) cursor = { x: 1, y: 1 };
    render();
  });
  svg.addEventListener('keydown', event => {
    const deltas = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (view !== 'design' || session.drawing || (!deltas[event.key] && event.key !== ' ')) return;
    event.preventDefault();
    cursor ??= { x: 1, y: 1 };
    if (event.key === ' ') {
      if (event.repeat) return;
      beforeMutation();
      session.begin(tool, cursor);
      session.finish();
    } else {
      const [dx, dy] = deltas[event.key];
      cursor = {
        x: Math.max(0, Math.min(session.board.width - 1, cursor.x + dx)),
        y: Math.max(0, Math.min(session.board.height - 1, cursor.y + dy))
      };
    }
    render();
  });

  byId('brushes').addEventListener('click', event => {
    const chosen = event.target.closest('[data-tool]');
    if (!chosen) return;
    tool = chosen.dataset.tool;
    changeView('design');
  });
  byId('views').addEventListener('click', event => {
    const chosen = event.target.closest('[data-view]');
    if (chosen) changeView(chosen.dataset.view);
  });
  byId('issues').addEventListener('click', event => {
    const chosen = event.target.closest('[data-kind]');
    if (!chosen || session.drawing) return;
    const next = { kind: chosen.dataset.kind, index: Number(chosen.dataset.index) };
    selected = selected?.kind === next.kind && selected.index === next.index ? null : next;
    changeView('proof');
  });

  function install(next) {
    clearStroke();
    session.replace(next);
    selected = null;
    cursor = null;
    syncFields();
    changeView('design');
  }

  byId('sample').addEventListener('change', async event => {
    const key = event.target.value;
    event.target.value = '';
    if (!key) return;
    const ticket = ++loadSequence;
    try {
      const next = await fetchSample(key);
      if (ticket === loadSequence) {
        message = '';
        install(next);
      }
    } catch (error) {
      if (ticket === loadSequence) {
        message = error.message;
        render();
      }
    }
  });

  for (const key of ['undo', 'redo']) {
    byId(key).addEventListener('click', () => {
      beforeMutation();
      session[key]();
      cursor = null;
      syncFields();
      render();
    });
  }

  byId('settings').addEventListener('submit', event => {
    event.preventDefault();
    try {
      const next = readBoard({
        ...session.board,
        title: byId('nameInput').value,
        pitchMm: byId('pitchInput').valueAsNumber
      });
      beforeMutation();
      install(next);
    } catch (error) {
      message = error.message;
      render();
    }
  });
  byId('newDraft').addEventListener('click', () => {
    beforeMutation();
    install(emptyBoard());
  });
  byId('openDraft').addEventListener('click', () => byId('fileInput').click());
  byId('fileInput').addEventListener('change', async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    const ticket = ++loadSequence;
    try {
      if (file.size > 64 * 1024) throw new Error('JSON 稿件不可超过 64 KiB。');
      const next = readBoard(JSON.parse(await file.text()));
      if (ticket === loadSequence) {
        message = '';
        install(next);
      }
    } catch (error) {
      if (ticket === loadSequence) {
        message = error instanceof SyntaxError ? 'JSON 稿件无法解析。' : error.message;
        render();
      }
    }
  });
  byId('saveDraft').addEventListener('click', () => {
    download(basename(session.board) + '.json', serialiseBoard(session.board), 'application/json');
  });

  for (const mode of ['cut', 'proof']) {
    byId(mode + 'Export').addEventListener('click', () => {
      try {
        const artifact = buildArtifact(session.board, mode);
        download(basename(session.board) + '-' + mode + '.svg', artifact, 'image/svg+xml');
        message = mode === 'cut' ? '已生成裁版 SVG。' : '已生成试刷 SVG。';
      } catch (error) {
        message = error.message;
      }
      render();
    });
  }

  syncFields();
  render();
}

let fallback = emptyBoard();
let loadNotice = '';
try {
  fallback = await fetchSample('loose');
} catch {
  loadNotice = '样板暂时无法读取，已打开空白稿。';
}
const restored = restoreBoard(storage, fallback);
wire(restored.board, restored.notice || loadNotice);
