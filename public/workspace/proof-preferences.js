import {readBoard, serialiseBoard} from "../model/board.js";

export const HANDOFF_KEY = "stencilgap.open-proof-once";
export const FALLBACK_SAMPLE = "bridged";

export function placeBoard(storage, board) {
  storage.setItem(HANDOFF_KEY, serialiseBoard(board));
}

export function takeBoard(storage) {
  const raw = storage.getItem(HANDOFF_KEY);
  if (raw === null) return null;
  storage.removeItem(HANDOFF_KEY);
  return readBoard(JSON.parse(raw));
}

export function nameFor(value, suffix) {
  const cleaned = value.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^[-_]+/, "").slice(0, 55);
  return (cleaned || "stencilgap") + suffix;
}

