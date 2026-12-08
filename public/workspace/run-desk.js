import {MAX_RUNS, RUN_FORMAT, readRun, recordRun, reviseRun, validKey} from "../model/print-run.js";

export const RUNS_KEY = "stencilgap.proof-desk.v1";
const MAX_INGEST = 256 * 1024;

function blank() {
  return {version: 1, sequence: 0, list: []};
}

export function readDesk(data) {
  if (!data || data.version !== 1 || !Number.isSafeInteger(data.sequence) || data.sequence < 0 ||
      !Array.isArray(data.list) || data.list.length > MAX_RUNS) {
    throw new Error("试刷档案版本或数量无效。");
  }
  const list = data.list.map(readRun);
  if (new Set(list.map(item => item.id)).size !== list.length) {
    throw new Error("试刷记录有重复标识。");
  }
  return {version: 1, sequence: data.sequence, list};
}

function readStorage(storage) {
  const raw = storage.getItem(RUNS_KEY);
  return raw === null ? blank() : readDesk(JSON.parse(raw));
}

export function importRun(text) {
  if (new TextEncoder().encode(text).length > MAX_INGEST) {
    throw new Error("试刷记录超过 256 KiB。");
  }
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    throw new Error("文件没有有效的试刷 JSON。");
  }
  return readRun(record);
}

export class RunDesk {
  constructor(storage, now = () => new Date(), random = () => crypto.randomUUID()) {
    this.storage = storage;
    this.now = now;
    this.random = random;
    this.state = this.load();
  }

  load() {
    try {
      this.warning = "";
      return readStorage(this.storage);
    } catch (error) {
      this.warning = "档案无法读取：" + error.message;
      return blank();
    }
  }

  refresh() {
    this.state = this.load();
    return this.state.list;
  }

  write(list) {
    if (this.warning) throw new Error(this.warning);
    const current = readStorage(this.storage);
    if (current.sequence !== this.state.sequence) {
      throw new Error("别的页面更新了档案，请先重读。");
    }
    const next = readDesk({version: 1, sequence: current.sequence + 1, list});
    this.storage.setItem(RUNS_KEY, JSON.stringify(next));
    this.state = next;
  }

  allocate() {
    const used = new Set(this.state.list.map(item => item.id));
    for (let i = 0; i < 12; i++) {
      const id = "proof-" + this.random().slice(0, 20);
      if (validKey(id) && !used.has(id)) return id;
    }
    throw new Error("无法分配试刷编号。");
  }

  add(board, setup) {
    const run = recordRun(this.allocate(), board, setup, this.now());
    this.write([run, ...this.state.list]);
    return run;
  }

  get(id) {
    const record = this.state.list.find(item => item.id === id);
    if (!record) throw new Error("找不到该试刷记录。");
    return record;
  }

  update(id, patch) {
    const edited = reviseRun(this.get(id), patch, this.now());
    this.write(this.state.list.map(item => item.id === id ? edited : item));
    return edited;
  }

  receive(record) {
    const incoming = readRun(record);
    const found = this.state.list.find(item => item.id === incoming.id);
    if (found && JSON.stringify(found) === JSON.stringify(incoming)) {
      return {seen: true, run: found};
    }
    const saved = found ? {...incoming, format: RUN_FORMAT, id: this.allocate()} : incoming;
    this.write([saved, ...this.state.list]);
    return {seen: false, run: saved};
  }

  remove(id) {
    this.get(id);
    this.write(this.state.list.filter(item => item.id !== id));
  }
}

