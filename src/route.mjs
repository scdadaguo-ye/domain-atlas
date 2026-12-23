// 正交走线。规则借鉴 diagram-design（MIT）：只走横竖线、不穿过别的框、不和别的线重叠、同一条边上的线头错开。
const STUB = 26, CLEAR = 10, SPREAD = 14, APART = 20; // 线头离拐角、线头之间的最小距离
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const span = (a, b) => a < b ? [a, b] : [b, a];
const same = (a, b) => Math.abs(a - b) < 0.5;
const covers = ([a1, a2], [b1, b2]) => Math.min(a2, b2) - Math.max(a1, b1);
export const segments = pts => pts.slice(1).map((b, i) => [pts[i], b]);
export function hits([a, b], r, pad = 0) {
  const [x1, x2] = span(a[0], b[0]), [y1, y2] = span(a[1], b[1]);
  return x2 > r.x - pad && x1 < r.x + r.w + pad && y2 > r.y - pad && y1 < r.y + r.h + pad;
}
export const simplify = pts => pts.filter((p, i) => {
  const a = pts[i - 1], b = pts[i + 1];
  if (a && same(a[0], p[0]) && same(a[1], p[1])) return false;
  return !a || !b || !((same(a[0], p[0]) && same(p[0], b[0])) || (same(a[1], p[1]) && same(p[1], b[1])));
});

// 多条线汇到一起时会重叠，合并成不重叠的线段再画，免得颜色变深
export function merge(lines) {
  const rows = { h: new Map(), v: new Map() };
  for (const [a, b] of lines.flatMap(segments)) {
    const flat = same(a[1], b[1]), key = flat ? a[1] : a[0], map = flat ? rows.h : rows.v;
    map.set(key, [...(map.get(key) ?? []), flat ? span(a[0], b[0]) : span(a[1], b[1])]);
  }
  const out = [];
  for (const [dir, map] of Object.entries(rows)) for (const [key, list] of map) {
    const joined = [];
    for (const [s, e] of list.sort((a, b) => a[0] - b[0])) {
      if (joined.length && s <= joined.at(-1)[1]) joined.at(-1)[1] = Math.max(joined.at(-1)[1], e);
      else joined.push([s, e]);
    }
    for (const [s, e] of joined) out.push(dir === 'h' ? [[s, key], [e, key]] : [[key, s], [key, e]]);
  }
  return out;
}

class Heap {
  items = [];
  push(cost, value) {
    const a = this.items;
    let i = a.push([cost, value]) - 1;
    for (let p; i && a[p = (i - 1) >> 1][0] > a[i][0]; i = p) [a[p], a[i]] = [a[i], a[p]];
  }
  pop() {
    const a = this.items, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        let c = 2 * i + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++;
        if (a[c][0] >= a[i][0]) break;
        [a[c], a[i]] = [a[i], a[c]];
        i = c;
      }
    }
    return top;
  }
}

export class Router {
  // borders：上下文和聚合的边框，可以穿过，但不要贴着走；labels：框上的标题，尽量别从字上压过去
  constructor(obstacles, borders = [], labels = []) { this.obstacles = [...obstacles]; this.borders = borders; this.labels = labels; this.laid = []; this.ports = []; }

  // 限定框占住一段边，旁边的线头要让开
  addQualifier(q) {
    this.obstacles.push(q);
    this.ports.push([q.x, q.y], [q.x + q.w, q.y], [q.x, q.y + q.h], [q.x + q.w, q.y + q.h]);
  }

  // 登记已经画好的线，后面的线会避开它
  add(owner, lines) {
    for (const pts of lines) {
      this.laid.push(...segments(pts).map(([a, b]) => ({ owner, a, b })));
      this.ports.push(pts[0], pts.at(-1));
    }
  }

  friction(a, b, owner) {
    const flat = same(a[1], b[1]);
    let cost = 0;
    for (const s of this.laid) {
      const sFlat = same(s.a[1], s.b[1]);
      if (flat === sFlat) {
        const apart = flat ? Math.abs(a[1] - s.a[1]) : Math.abs(a[0] - s.a[0]);
        const shared = flat ? covers(span(a[0], b[0]), span(s.a[0], s.b[0])) : covers(span(a[1], b[1]), span(s.a[1], s.b[1]));
        if (shared <= 0) continue;
        if (s.owner === owner) { if (apart < 0.5) cost -= shared * 0.7; } // 同一条关系的分支，鼓励并到主干上
        else if (apart < CLEAR) cost += 300 + shared * 3;
      } else if (s.owner !== owner && hits([a, b], { x: Math.min(s.a[0], s.b[0]), y: Math.min(s.a[1], s.b[1]), w: Math.abs(s.a[0] - s.b[0]), h: Math.abs(s.a[1] - s.b[1]) }, 0.1)) cost += 40;
    }
    for (const [c, d] of this.borders) {
      if (flat !== same(c[1], d[1]) || Math.abs(flat ? a[1] - c[1] : a[0] - c[0]) >= 8) continue;
      const shared = flat ? covers(span(a[0], b[0]), span(c[0], d[0])) : covers(span(a[1], b[1]), span(c[1], d[1]));
      if (shared > 0) cost += 30 + shared * 2;
    }
    for (const l of this.labels) if (hits([a, b], l, 2)) cost += 80;
    return cost;
  }

  blocked(a, b, skip = []) { return this.obstacles.some(o => !skip.includes(o) && hits([a, b], o, CLEAR - 1)); }
  taken(p) { return this.ports.some(q => Math.abs(p[0] - q[0]) < APART && Math.abs(p[1] - q[1]) < APART); }

  // 限定框贴在这个位置会不会盖住标题
  hides([x, y], d, qual) {
    if (!qual) return false;
    const q = { x: d[0] > 0 ? x : d[0] ? x - qual.w : x - qual.w / 2, y: d[1] > 0 ? y : d[1] ? y - qual.h : y - qual.h / 2, w: qual.w, h: qual.h };
    return this.labels.some(l => hits([[q.x, q.y], [q.x + q.w, q.y + q.h]], l));
  }

  portsOf(box, other, qual) {
    const out = [];
    for (const d of SIDES) {
      const flat = d[0] !== 0; // 从左右两边出去，沿竖边找位置
      const [lo, len, mid] = flat ? [box.y, box.h, other.y + other.h / 2] : [box.x, box.w, other.x + other.w / 2];
      const centre = lo + len / 2, spots = new Set([Math.round(mid)]);
      for (let k = 0; k * 24 < len / 2; k++) { spots.add(Math.round(centre + k * 24)); spots.add(Math.round(centre - k * 24)); }
      for (const at of spots) {
        if (at < lo + SPREAD || at > lo + len - SPREAD) continue;
        const p = flat ? [d[0] > 0 ? box.x + box.w : box.x, at] : [at, d[1] > 0 ? box.y + box.h : box.y];
        if (this.taken(p)) continue;
        const reach = qual ? (flat ? qual.w : qual.h) : 0;
        const start = [p[0] + d[0] * reach, p[1] + d[1] * reach], stub = [start[0] + d[0] * STUB, start[1] + d[1] * STUB];
        if (this.blocked(start, stub, [box])) continue;
        out.push({ p, d, start, stub, cost: Math.abs(at - centre) * 0.2 + (this.hides(p, d, qual) ? 500 : 0) });
      }
    }
    return out;
  }

  // 两个框正对着、中间没东西，就直接连直线
  straight(a, b, qual) {
    for (const d of SIDES) {
      const flat = d[0] !== 0, forward = d[0] + d[1] > 0;
      const gap = flat ? (forward ? b.x - a.x - a.w : a.x - b.x - b.w) : (forward ? b.y - a.y - a.h : a.y - b.y - b.h);
      const reach = qual ? (flat ? qual.w : qual.h) : 0;
      if (gap < reach + 18) continue;
      const [lo, hi] = flat ? [Math.max(a.y, b.y), Math.min(a.y + a.h, b.y + b.h)] : [Math.max(a.x, b.x), Math.min(a.x + a.w, b.x + b.w)];
      for (let k = 0; k * 12 <= (hi - lo) / 2 - SPREAD; k++) for (const sign of k ? [1, -1] : [1]) {
        const at = Math.round((lo + hi) / 2) + sign * k * 12;
        const p = flat ? [forward ? a.x + a.w : a.x, at] : [at, forward ? a.y + a.h : a.y];
        const q = flat ? [forward ? b.x : b.x + b.w, at] : [at, forward ? b.y : b.y + b.h];
        const start = [p[0] + d[0] * reach, p[1] + d[1] * reach];
        if (this.taken(p) || this.taken(q) || this.hides(p, d, qual) || this.blocked(start, q, [a, b]) || this.friction(start, q) > 40) continue;
        return { port: { p, d }, line: [start, q] };
      }
    }
  }

  connect(a, b, { owner, qual, trunk } = {}) {
    if (!trunk) {
      const direct = this.straight(a, b, qual);
      if (direct) return direct;
    }
    const from = trunk ? [trunk] : this.portsOf(a, b, qual), to = this.portsOf(b, a);
    if (!from.length || !to.length) return null;
    const axis = i => [...new Set([
      ...from.map(s => s.stub[i]), ...to.map(s => s.stub[i]),
      ...this.obstacles.flatMap(o => i ? [o.y - 18, o.y + o.h + 18] : [o.x - 18, o.x + o.w + 18]),
      ...this.borders.filter(([c, d]) => same(c[i], d[i])).flatMap(([c]) => [c[i] - 14, c[i] + 14]),
    ])].sort((p, q) => p - q);
    const xs = axis(0), ys = axis(1), xi = new Map(xs.map((x, i) => [x, i])), yi = new Map(ys.map((y, i) => [y, i]));
    const id = (x, y, flat) => (x * ys.length + y) * 2 + (flat ? 1 : 0);
    const best = new Float64Array(xs.length * ys.length * 2).fill(Infinity), via = new Int32Array(best.length).fill(-1);
    const heap = new Heap(), origin = new Map(), goals = Map.groupBy(to, s => xi.get(s.stub[0]) * ys.length + yi.get(s.stub[1]));
    for (const s of from) {
      const k = id(xi.get(s.stub[0]), yi.get(s.stub[1]), s.d[0] !== 0);
      if (s.cost < best[k]) { best[k] = s.cost ?? 0; origin.set(k, s); heap.push(best[k], k); }
    }
    let end, total = Infinity;
    while (heap.items.length) {
      const [cost, k] = heap.pop();
      if (cost >= total) break;
      if (cost > best[k]) continue;
      const flat = k & 1, cell = k >> 1, x = Math.floor(cell / ys.length), y = cell % ys.length;
      for (const g of goals.get(cell) ?? []) {
        const sum = cost + g.cost + ((g.d[0] !== 0) === !!flat ? 0 : 60);
        if (sum < total) { total = sum; end = [k, g]; }
      }
      for (const [dx, dy] of SIDES) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= xs.length || ny >= ys.length) continue;
        const p = [xs[x], ys[y]], q = [xs[nx], ys[ny]];
        if (this.blocked(p, q)) continue;
        const next = id(nx, ny, dx !== 0), length = Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
        const sum = cost + Math.max(length * 0.2, length + this.friction(p, q, owner)) + (!!flat === (dx !== 0) ? 0 : 60);
        if (sum < best[next]) { best[next] = sum; via[next] = k; heap.push(sum, next); }
      }
    }
    if (!end) return null;
    const path = [];
    let k = end[0];
    for (; k !== -1; k = via[k]) { path.unshift([xs[Math.floor((k >> 1) / ys.length)], ys[(k >> 1) % ys.length]]); if (via[k] === -1) break; }
    const port = origin.get(k);
    return { port, line: simplify([port.start, ...path, end[1].start]) };
  }
}
