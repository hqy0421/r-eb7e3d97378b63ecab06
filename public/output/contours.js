// Edges are directed with the interior on the right in screen coordinates.
// At a diagonal touch, taking a right turn first keeps the two openings separate.
export function contours(mask, width, height) {
  const edges = [];
  const outgoing = new Map();
  const inside = (x, y) => x >= 0 && x < width && y >= 0 && y < height && mask[y * width + x];
  const key = (x, y) => y * (width + 1) + x;

  function add(x, y, endX, endY, dir) {
    const edge = { x, y, endX, endY, dir, visited: false };
    const start = key(x, y);
    if (!outgoing.has(start)) outgoing.set(start, new Map());
    outgoing.get(start).set(dir, edge);
    edges.push(edge);
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inside(x, y)) continue;
      if (!inside(x, y - 1)) add(x, y, x + 1, y, 0);
      if (!inside(x + 1, y)) add(x + 1, y, x + 1, y + 1, 1);
      if (!inside(x, y + 1)) add(x + 1, y + 1, x, y + 1, 2);
      if (!inside(x - 1, y)) add(x, y + 1, x, y, 3);
    }
  }

  const rings = [];
  for (const start of edges) {
    if (start.visited) continue;
    const path = [];
    let edge = start;
    do {
      if (!edge || edge.visited) throw new Error('轮廓没有闭合。');
      edge.visited = true;
      path.push(edge);
      const candidates = outgoing.get(key(edge.endX, edge.endY));
      edge = [1, 0, 3, 2].map(turn => candidates.get((edge.dir + turn) % 4)).find(Boolean);
    } while (edge !== start);
    rings.push(path.flatMap((point, i) => {
      const previous = path[(i + path.length - 1) % path.length];
      return point.dir !== previous.dir ? [{ x: point.x, y: point.y }] : [];
    }));
  }
  return rings;
}

export function pathData(rings) {
  return rings.map(ring =>
    ring.map(({ x, y }, index) => (index === 0 ? 'M' : 'L') + x + ' ' + y).join(' ') + ' Z'
  ).join(' ');
}
