import { contours, pathData } from '../output/contours.js';
import { pathsFor } from '../output/artifacts.js';
import { hasCell } from '../model/board.js';

export function clientCell(svg, board, clientX, clientY) {
  const transform = svg.getScreenCTM();
  if (!transform) return null;
  const pos = new DOMPoint(clientX, clientY).matrixTransform(transform.inverse());
  const x = Math.floor(pos.x);
  const y = Math.floor(pos.y);
  return hasCell(board, x, y) ? { x, y } : null;
}

export class BoardView {
  #svg;
  #parts;
  #board;
  #paths;

  constructor(svg) {
    this.#svg = svg;
    this.#parts = {};
    for (const name of ['sheet', 'rim', 'ink', 'gap', 'detached', 'gridLayer', 'focusRegion', 'cursorCell']) {
      this.#parts[name] = svg.querySelector('#' + name);
    }
  }

  draw(board, report, view, selection, cursor) {
    const { width, height } = board;
    const { sheet, rim, ink, gap, detached, gridLayer, focusRegion, cursorCell } = this.#parts;
    if (this.#board !== board) {
      this.#board = board;
      this.#paths = pathsFor(board, report);
      this.#svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
      this.#svg.style.aspectRatio = width + ' / ' + height;
      this.#svg.style.maxWidth = (68 * width / height) + 'vh';
      for (const rect of [sheet, gridLayer]) {
        rect.setAttribute('width', width);
        rect.setAttribute('height', height);
      }
      rim.setAttribute('d', 'M0 0H' + width + 'V' + height + 'H0Z M1 1H' + (width - 1) + 'V' + (height - 1) + 'H1Z');
      ink.setAttribute('d', this.#paths.opening);
    }
    gap.setAttribute('d', view === 'cut' ? '' : this.#paths.gaps);
    detached.setAttribute('d', view === 'design' ? '' : this.#paths.islands);
    rim.setAttribute('visibility', view === 'proof' ? 'hidden' : 'visible');

    let outline = '';
    if (selection) {
      const mask = new Uint8Array(width * height);
      for (const index of selection.cells) mask[index] = 1;
      outline = pathData(contours(mask, width, height));
    }
    focusRegion.setAttribute('d', outline);
    cursorCell.setAttribute('visibility', cursor ? 'visible' : 'hidden');
    if (cursor) {
      cursorCell.setAttribute('x', cursor.x);
      cursorCell.setAttribute('y', cursor.y);
    }
  }
}
