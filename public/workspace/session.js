import { readBoard, serialiseBoard } from '../model/board.js';
import { applySegment } from '../editing/stroke.js';

export const STORAGE_KEY = 'stencilgap.active.v1';
const HISTORY_LIMIT = 60;

export function restoreBoard(storage, fallback) {
  try {
    const saved = storage.getItem(STORAGE_KEY);
    if (saved !== null) return { board: readBoard(JSON.parse(saved)), notice: '已恢复本机稿件。' };
  } catch {
    return { board: fallback, notice: '本机稿件无法读取，已打开示例。' };
  }
  return { board: fallback, notice: '' };
}

export class DraftSession {
  #undo = [];
  #redo = [];
  #stroke = null;
  #board;
  #storage;

  constructor(board, storage) {
    this.#board = board;
    this.#storage = storage;
    this.notice = '';
  }

  get board() { return this.#stroke?.draft ?? this.#board; }
  get drawing() { return this.#stroke !== null; }
  get canUndo() { return this.#undo.length > 0; }
  get canRedo() { return this.#redo.length > 0; }

  #persist() {
    try {
      this.#storage.setItem(STORAGE_KEY, serialiseBoard(this.#board));
      this.notice = '';
    } catch {
      this.notice = '本机无法暂存，请下载可编辑稿。';
    }
  }

  #commit(next) {
    if (next === this.#board) return;
    this.#undo.push(this.#board);
    if (this.#undo.length > HISTORY_LIMIT) this.#undo.shift();
    this.#redo.length = 0;
    this.#board = next;
    this.#persist();
  }

  begin(tool, at) {
    if (this.drawing) return;
    this.#stroke = { tool, last: at, draft: applySegment(this.#board, tool, at) };
  }

  move(at) {
    if (!this.#stroke) return;
    const { draft, tool, last } = this.#stroke;
    if (at) this.#stroke.draft = applySegment(draft, tool, last ?? at, at);
    this.#stroke.last = at;
  }

  finish() {
    if (!this.#stroke) return;
    const { draft } = this.#stroke;
    this.#stroke = null;
    // A stroke can traverse the same cells repeatedly. The committed state is saved once.
    this.#commit(draft);
  }

  cancel() { this.#stroke = null; }

  replace(value) {
    const next = readBoard(value);
    this.cancel();
    this.#commit(next);
  }

  undo() {
    this.cancel();
    if (!this.canUndo) return;
    this.#redo.push(this.#board);
    this.#board = this.#undo.pop();
    this.#persist();
  }

  redo() {
    this.cancel();
    if (!this.canRedo) return;
    this.#undo.push(this.#board);
    this.#board = this.#redo.pop();
    this.#persist();
  }
}
