import {readBoard} from "../model/board.js";
import {STATUSES} from "../model/print-run.js";
import {generateSwatch, printableRun, statusNames} from "../output/run-sheet.js";
import {importRun, RUNS_KEY} from "../workspace/run-desk.js";
import {nameFor} from "../workspace/proof-preferences.js";
import {action, choices, dateTime, download, id, node, table} from "./components.js";

const MAX_UPLOAD = 256 * 1024;

export class ArchiveView {
  constructor(state, showMix, notify) {
    this.state = state;
    this.showMix = showMix;
    this.notify = notify;
    this.active = null;
    this.filter = id("find-run");
    this.input = id("import-run");
    this.edit = id("run-review");
    this.details = id("run-detail");
    this.archive = id("archive");

    const kinds = STATUSES.map(status => [status, statusNames[status]]);
    choices(this.filter.elements.state, [["", "全部"], ...kinds]);
    choices(this.edit.elements.outcome, kinds);
    this.filter.addEventListener("input", () => this.drawList());
    this.filter.addEventListener("submit", e => e.preventDefault());
    this.input.addEventListener("submit", e => this.readFile(e));
    this.edit.addEventListener("submit", e => this.saveReview(e));
    this.edit.elements.outcome.addEventListener("change", () => this.syncRequirement());
    id("refresh-runs").addEventListener("click", () => this.refresh());
    id("reload-mix").addEventListener("click", () => this.active && this.showMix(this.selected()));
    id("run-json").addEventListener("click", () => this.exportJSON());
    id("run-print").addEventListener("click", () => this.exportHTML());
    id("run-remove").addEventListener("click", () => this.remove());
    addEventListener("storage", event => {
      if (event.key === RUNS_KEY) this.notify("另一个页面更新了试刷档案，请先重读。", true);
    });
  }

  async perform(task) {
    try {
      if (navigator.locks) return await navigator.locks.request(RUNS_KEY, task);
      return task();
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  selected() {
    return this.state.get(this.active);
  }

  filterRows() {
    const fields = this.filter.elements;
    const term = fields.text.value.trim().toLocaleLowerCase();
    return this.state.state.list.filter(run =>
      (!fields.state.value || run.status === fields.state.value) &&
      (!term || [run.board.title, run.recipe.label, run.recipe.stock]
        .some(value => value.toLocaleLowerCase().includes(term))),
    );
  }

  drawList() {
    const rows = this.filterRows().map(run => {
      const choice = action(run.board.title, () => this.select(run.id));
      choice.setAttribute("aria-pressed", String(this.active === run.id));
      return [choice, run.recipe.label, run.recipe.stock, statusNames[run.status], dateTime(run.modified)];
    });
    this.archive.replaceChildren(table(
      ["纸样", "配方", "纸材", "状态", "更新"], rows, "试刷记录",
      "没有符合条件的记录。",
    ));
  }

  select(id) {
    this.active = id;
    this.draw();
    this.details.scrollIntoView({block: "nearest"});
  }

  refresh() {
    const rows = this.state.refresh();
    if (!rows.some(record => record.id === this.active)) this.active = null;
    this.draw();
    this.notify(this.state.warning || "已重读试刷档案。", Boolean(this.state.warning));
  }

  draw() {
    this.drawList();
    this.details.hidden = !this.active;
    if (this.active) this.drawSelected(this.selected());
  }

  drawSelected(run) {
    const board = readBoard(run.board);
    id("current-run").textContent = board.title + " · " + run.recipe.label;
    id("run-date").textContent = dateTime(run.modified);
    const graph = id("run-proof");
    const caption = node("figcaption", run.recipe.stock);
    const drawing = node("div");
    drawing.innerHTML = generateSwatch(board, run.recipe, true);
    graph.replaceChildren(caption, drawing);
    const fields = this.edit.elements;
    fields.outcome.value = run.status;
    fields.comment.value = run.comment;
    this.syncRequirement();
  }

  syncRequirement() {
    const fields = this.edit.elements;
    fields.comment.required = fields.outcome.value === "repeat";
  }

  async keep(board, setup) {
    await this.perform(() => {
      const created = this.state.add(board, setup);
      this.active = created.id;
      this.draw();
      this.notify("已保留试刷及当前稿件。");
    });
  }

  saveReview(event) {
    event.preventDefault();
    const fields = this.edit.elements;
    const key = this.active;
    const draft = {status: fields.outcome.value, comment: fields.comment.value};
    this.perform(() => {
      this.state.update(key, draft);
      this.draw();
      this.notify("试刷结果已保存。");
    });
  }

  async readFile(event) {
    event.preventDefault();
    const file = this.input.elements.file.files[0];
    if (!file) return;
    event.submitter.disabled = true;
    try {
      if (file.size > MAX_UPLOAD) throw new Error("试刷记录超过 256 KiB。");
      const value = importRun(await file.text());
      await this.perform(() => {
        const result = this.state.receive(value);
        this.active = result.run.id;
        this.draw();
        this.input.reset();
        this.notify(result.seen ? "这份记录已在档案里。" : "已把试刷记录导入档案。");
      });
    } catch (error) {
      this.notify(error.message, true);
    } finally {
      event.submitter.disabled = false;
    }
  }

  remove() {
    if (!this.active || !confirm("从试刷档案移除这份记录？")) return;
    const key = this.active;
    this.perform(() => {
      this.state.remove(key);
      this.active = null;
      this.draw();
      this.notify("已从试刷档案移除。");
    });
  }

  exportJSON() {
    const run = this.selected();
    download(JSON.stringify(run, null, 2) + "\n", nameFor(run.board.title, "-run.json"), "application/json");
    this.notify("已下载带原稿的试刷记录。");
  }

  exportHTML() {
    const run = this.selected();
    download(printableRun(run, true), nameFor(run.board.title, "-handoff.html"), "text/html;charset=utf-8");
    this.notify("已下载可离线打开的交接纸样。");
  }
}

