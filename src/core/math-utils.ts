/** 通用数学工具 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 方位角归一化到 [0, 2π) */
export function normalizeAngle(a: number): number {
  const twoPi = Math.PI * 2;
  return ((a % twoPi) + twoPi) % twoPi;
}

/** 两点方位角(测量坐标: x 东、y 北, 自北顺时针) */
export function azimuthBetween(
  x1: number, y1: number, x2: number, y2: number,
): number {
  return normalizeAngle(Math.atan2(x2 - x1, y2 - y1));
}

export function distance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

/** 角度差 a-b 归一化到 (-π, π] */
export function angleDiff(a: number, b: number): number {
  let d = normalizeAngle(a - b);
  if (d > Math.PI) d -= Math.PI * 2;
  return d;
}

/** 桩号格式化 K##+###.## */
export function formatStation(station: number): string {
  const km = Math.floor(station / 1000);
  const m = station - km * 1000;
  return `K${km}+${m.toFixed(2).padStart(6, '0')}`;
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * 缓和曲线(回旋线)局部坐标: 局部系 x 轴指向 ZH 切线方向, y 轴指向曲线内侧。
 * l 为距 ZH 的弧长, Ls 为缓和曲线全长, R 为终点圆曲线半径。
 * 展开至 l^11 项, 保证 Ls/R 较大时仍有亚毫米级精度。
 */
export function spiralLocalXY(l: number, Ls: number, R: number): { x: number; y: number } {
  const a = Ls * R; // 回旋线参数 A² = Ls·R
  const l2 = l * l;
  const l4 = l2 * l2;
  const l6 = l4 * l2;
  const l8 = l4 * l4;
  const l10 = l8 * l2;
  const x =
    l -
    l * l4 / (40 * a * a) +
    l * l8 / (3456 * a * a * a * a) -
    l * l10 * l2 / (599040 * Math.pow(a, 6));
  const y =
    l * l2 / (6 * a) -
    l * l6 / (336 * a * a * a) +
    l * l10 / (42240 * Math.pow(a, 5));
  return { x, y };
}

/** 缓和曲线在弧长 l 处的切线偏角(弧度) */
export function spiralTangentDeflection(l: number, Ls: number, R: number): number {
  const a = Ls * R;
  return (l * l) / (2 * a);
}

/** 线性插值查表(节点必须升序) */
export function interpTable(nodes: { s: number; v: number }[], s: number): number {
  if (s <= nodes[0].s) return nodes[0].v;
  const last = nodes[nodes.length - 1];
  if (s >= last.s) return last.v;
  let lo = 0;
  let hi = nodes.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (nodes[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = nodes[lo];
  const b = nodes[hi];
  return lerp(a.v, b.v, (s - a.s) / (b.s - a.s));
}
