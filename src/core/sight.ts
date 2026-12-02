/**
 * 视距校核引擎
 * 方法: 沿路线以 finInterval 建立横断面"鳍面"(由路面/护栏/边坡/绿化轮廓折线构成),
 *       视点与目标点轨迹线沿车道中线横偏布置, 视线(三维线段)与各鳍面逐段求交,
 *       首个被穿过的实体轮廓即遮挡物。等价于横净距法的三维推广, 同时反映:
 *         - 平面圆曲线内侧边坡/护栏遮挡(横向)
 *         - 凸形竖曲线路面遮挡(竖向)
 *         - 中分带绿化、对向护栏遮挡
 *         - DEM 地形遮挡
 */
import type {
  AlignmentFrame,
  CheckRun,
  CrossSectionPoint,
  ObstructionKind,
  SightCondition,
  StationCheckResult,
} from '../types';
import { EYE_HEIGHT, HEADLIGHT_BEAM_ANGLE_DEG, HEADLIGHT_HEIGHT, OBJECT_HEIGHT } from '../types';
import type { Alignment3D } from './alignment3d';
import type { CrossSectionModel } from './cross-section';
import type { DEMModel } from './dem';
import { clamp } from './math-utils';

export interface FinSegment {
  /** 世界坐标端点(轮廓折线相邻两点) */
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  kind: CrossSectionPoint['kind'];
}

export interface FinSection {
  station: number;
  frame: AlignmentFrame;
  segments: FinSegment[];
  /** 鳍面 2D 包围盒(测量平面), 用于快速剔除 */
  minX: number; maxX: number; minY: number; maxY: number;
}

export interface FinScene {
  finInterval: number;
  startStation: number;
  endStation: number;
  fins: FinSection[];
}

export interface SightCheckOptions {
  condition: SightCondition;
  requiredSD: number;
  stationInterval: number;
  finInterval: number;
  /** 驾驶员所在车道横偏(m): 右幅车道中线, 如 3.0 */
  eyeLaneOffset: number;
  /** 目标点轨迹横偏(m), 同车道 */
  targetLaneOffset: number;
  /** 雾天能见度(m) */
  fogVisibility?: number;
  includeDEM?: boolean;
}

const KIND_MAP: Record<CrossSectionPoint['kind'], ObstructionKind> = {
  road: 'crest-curve',
  shoulder: 'crest-curve',
  barrier: 'barrier',
  slope: 'cut-slope',
  'fill-slope': 'fill-slope',
  green: 'green',
  ditch: 'cut-slope',
  terrain: 'terrain',
};

/** 预构建全线鳍面场景 */
export function buildFinScene(
  align: Alignment3D,
  xsModel: CrossSectionModel,
  finInterval: number,
): FinScene {
  const start = align.horizontal.data.startStation;
  const end = align.length;
  const n = Math.ceil((end - start) / finInterval);
  const fins: FinSection[] = [];
  for (let i = 0; i <= n; i++) {
    const station = Math.min(start + i * finInterval, end);
    const frame = align.frameAt(station);
    const profile = xsModel.profileWorldAt(align, frame);
    const segments: FinSegment[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < profile.length - 1; k++) {
      const a = profile[k];
      const b = profile[k + 1];
      segments.push({
        ax: a.x, ay: a.y, az: a.z,
        bx: b.x, by: b.y, bz: b.z,
        kind: b.kind,
      });
      minX = Math.min(minX, a.x, b.x);
      maxX = Math.max(maxX, a.x, b.x);
      minY = Math.min(minY, a.y, b.y);
      maxY = Math.max(maxY, a.y, b.y);
    }
    fins.push({ station, frame, segments, minX, maxX, minY, maxY });
  }
  return { finInterval, startStation: start, endStation: end, fins };
}

interface Ray3 {
  ox: number; oy: number; oz: number;
  dx: number; dy: number; dz: number;
  length: number;
}

interface HitResult {
  distance: number;
  point: { x: number; y: number; z: number };
  kind: ObstructionKind;
}

/** 视线与鳍面内所有轮廓段求交, 返回最近交点 */
function intersectFin(ray: Ray3, fin: FinSection, dem: DEMModel | null): HitResult | null {
  const f = fin.frame;
  // 包围盒快速剔除
  if (
    ray.ox < fin.minX && ray.ox + ray.dx * ray.length < fin.minX ||
    ray.ox > fin.maxX && ray.ox + ray.dx * ray.length > fin.maxX ||
    ray.oy < fin.minY && ray.oy + ray.dy * ray.length < fin.minY ||
    ray.oy > fin.maxY && ray.oy + ray.dy * ray.length > fin.maxY
  ) {
    return null;
  }

  // 视线与鳍面平面(过 frame 原点、法向=水平切线)的交点参数 t
  const nx = Math.sin(f.azimuth);
  const ny = Math.cos(f.azimuth);
  const denom = ray.dx * nx + ray.dy * ny;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((f.x - ray.ox) * nx + (f.y - ray.oy) * ny) / denom;
  if (t <= 0.05 || t >= ray.length - 0.05) return null;

  const hx = ray.ox + ray.dx * t;
  const hy = ray.oy + ray.dy * t;
  const hz = ray.oz + ray.dz * t;

  // 交点转局部横偏
  const rx = hx - f.x;
  const ry = hy - f.y;
  const offset = rx * f.normalX + ry * f.normalY;

  // 1) 与横断面轮廓折线各段比较(局部 2D: offset-z)
  const hits: HitResult[] = [];
  const consider = (oz0: number, oz1: number, z0: number, z1: number, kind: CrossSectionPoint['kind']) => {
    const lo = Math.min(oz0, oz1);
    const hi = Math.max(oz0, oz1);
    if (offset < lo - 1e-7 || offset > hi + 1e-7) return;
    const u = hi - lo < 1e-12 ? 0 : (offset - lo) / (hi - lo);
    const surfaceZ = z0 + (z1 - z0) * u;
    // 视线低于实体表面 -> 被挡。2mm 容差仅用于消除浮点噪声, 不引入安全裕量
    // (过宽容差会在凸竖曲线上产生数米的系统性视距保守偏差)
    if (hz <= surfaceZ + 0.002) {
      hits.push({
        distance: t,
        point: { x: hx, y: hy, z: Math.max(hz, surfaceZ) },
        kind: KIND_MAP[kind],
      });
    }
  };

  for (const seg of fin.segments) {
    const oa = (seg.ax - f.x) * f.normalX + (seg.ay - f.y) * f.normalY;
    const ob = (seg.bx - f.x) * f.normalX + (seg.by - f.y) * f.normalY;
    consider(oa, ob, seg.az, seg.bz, seg.kind);
  }

  // 2) DEM 地形检查(视线低于地面即遮挡)
  if (dem) {
    const groundZ = dem.heightAt(hx, hy);
    if (hz <= groundZ + 0.002) {
      hits.push({
        distance: t,
        point: { x: hx, y: hy, z: groundZ },
        kind: 'terrain',
      });
    }
  }
  if (hits.length === 0) return null;
  return hits.reduce((a, b) => (a.distance <= b.distance ? a : b));
}

/** 单桩号视距求解: 二分搜索最长无遮挡视线 */
function checkStation(
  station: number,
  scene: FinScene,
  align: Alignment3D,
  dem: DEMModel | null,
  opt: SightCheckOptions,
): StationCheckResult {
  const frame = align.frameAt(station);
  const eyeBase = align.worldPoint(frame, opt.eyeLaneOffset, 0);
  const eyePoint = { x: eyeBase.x, y: eyeBase.y, z: eyeBase.z + EYE_HEIGHT };

  // 搜索上限: 规范要求视距之外保留 50m 余量, 确保临界遮挡可被完整定位
  const maxRay = Math.min(opt.requiredSD + 50, align.length - station);
  const rayAt = (d: number): Ray3 => {
    const s2 = clamp(station + d, station, align.length);
    const f2 = align.frameAt(s2);
    const tgtBase = align.worldPoint(f2, opt.targetLaneOffset, 0);
    let tz: number;
    if (opt.condition === 'night') {
      // 夜间: 灯光照到路面即可见, 目标取地面(灯光高度另行约束)
      tz = tgtBase.z;
    } else {
      tz = tgtBase.z + OBJECT_HEIGHT;
    }
    const dx = tgtBase.x - eyePoint.x;
    const dy = tgtBase.y - eyePoint.y;
    const dz = tz - eyePoint.z;
    const len = Math.hypot(dx, dy, dz);
    return {
      ox: eyePoint.x, oy: eyePoint.y, oz: eyePoint.z,
      dx: dx / len, dy: dy / len, dz: dz / len,
      length: len,
    };
  };

  /**
   * 给定桩号视线长度 d 是否无遮挡; 返回首个命中。
   * 注意: 命中距离统一以"桩号增量"表达, 与二分搜索域一致, 避免三维射线参数 t 与桩号混用。
   */
  const castRay = (d: number): { stationDist: number; hit: HitResult } | null => {
    const ray = rayAt(d);
    let nearest: HitResult | null = null;
    // 跳过视点所在鳍面(t≈0), 从下一鳍面开始检测
    const i0 =
      Math.floor((station - scene.startStation) / scene.finInterval) + 1;
    const i1 = Math.min(
      scene.fins.length - 1,
      Math.ceil((station + d - scene.startStation) / scene.finInterval),
    );
    for (let i = i0; i <= i1; i++) {
      const hit = intersectFin(ray, scene.fins[i], dem);
      if (hit && (!nearest || hit.distance < nearest.distance)) nearest = hit;
    }
    if (!nearest) return null;
    // 三维射线参数 t(≈沿视线弧长) 换算为桩号增量: 比例 d / ray.length
    const stationDist = (nearest.distance / ray.length) * d;
    return { stationDist, hit: nearest };
  };

  // 夜间: 前照灯约束 —— 灯光束向下 β, 仅光束锥内目标可见。
  // 等效限制: 视线俯角不能小于灯光束边界, 且有效距离受 h/tanβ 与凹竖曲线控制。
  let nightCap = Infinity;
  if (opt.condition === 'night') {
    const beta = (HEADLIGHT_BEAM_ANGLE_DEG * Math.PI) / 180;
    // 沿桩号扫描, 找灯光束(起点灯高 0.8m、俯角 β)首次被路面拦截的距离
    const lightOrigin = { ...eyeBase, z: eyeBase.z + HEADLIGHT_HEIGHT };
    const step = scene.finInterval;
    let cap = maxRay;
    for (let d = step; d <= maxRay; d += step) {
      const f2 = align.frameAt(clamp(station + d, station, align.length));
      const beamZ = lightOrigin.z - Math.tan(beta) * d;
      const ground = align.worldPoint(f2, opt.targetLaneOffset, 0).z;
      if (beamZ <= ground + 0.002) {
        cap = d;
        break;
      }
    }
    nightCap = cap;
  }

  const effectiveMax = Math.min(
    maxRay,
    opt.condition === 'fog' ? (opt.fogVisibility ?? 100) : Infinity,
    nightCap,
  );

  // 先看满视线是否通畅
  let firstHit = castRay(effectiveMax);
  let available: number;
  if (!firstHit) {
    available = effectiveMax;
  } else {
    // 二分(桩号域): 视线可达性关于长度单调(短视线必不被长视线的遮挡点挡)。
    // 上界用 effectiveMax 而非满射线触点距离 —— 触点距离是相对长射线的,
    // 不能约束更短、方向更平缓的视线。每次 castRay(mid) 独立回答 mid 是否通畅。
    let lo = 0;
    let hi = effectiveMax;
    for (let iter = 0; iter < 18; iter++) {
      const mid = (lo + hi) / 2;
      const hit = castRay(mid);
      if (hit) hi = mid;
      else lo = mid;
    }
    available = lo;
    firstHit = castRay(hi) ?? firstHit;
  }
  const firstHitResult = firstHit?.hit ?? null;
  const obstructionStationDist = firstHit?.stationDist ?? null;

  const pass = available + 0.5 >= opt.requiredSD;
  const targetFrame = align.frameAt(clamp(station + available, station, align.length));
  const targetBase = align.worldPoint(targetFrame, opt.targetLaneOffset, 0);
  return {
    station,
    availableSightDistance: Math.round(available * 100) / 100,
    requiredSightDistance: opt.requiredSD,
    pass,
    obstructionDistance:
      firstHitResult && obstructionStationDist !== null
        ? Math.round(obstructionStationDist * 100) / 100
        : null,
    obstructionKind: firstHitResult ? firstHitResult.kind : null,
    obstructionPoint: firstHitResult ? firstHitResult.point : null,
    eyePoint,
    targetPoint: { x: targetBase.x, y: targetBase.y, z: targetBase.z + (opt.condition === 'night' ? 0 : OBJECT_HEIGHT) },
    condition: opt.condition,
  };
}

export interface CheckBatchResult {
  results: StationCheckResult[];
  elapsedMs: number;
}

/** 全线逐桩校核(Worker 内调用) */
export function runCheckBatch(
  align: Alignment3D,
  xsModel: CrossSectionModel,
  dem: DEMModel | null,
  opt: SightCheckOptions,
  onProgress?: (pct: number) => void,
): CheckBatchResult {
  const t0 = performance.now();
  const scene = buildFinScene(align, xsModel, opt.finInterval);
  const start = align.horizontal.data.startStation;
  const count = Math.floor((align.length - start) / opt.stationInterval);
  const results: StationCheckResult[] = [];
  for (let i = 0; i <= count; i++) {
    const station = start + i * opt.stationInterval;
    results.push(checkStation(station, scene, align, dem, opt));
    if (onProgress && (i & 31) === 0) {
      onProgress(i / count);
    }
  }
  return { results, elapsedMs: performance.now() - t0 };
}

/** 组装 CheckRun 持久化对象 */
export function assembleCheckRun(
  projectId: string,
  opt: SightCheckOptions,
  batch: CheckBatchResult,
  schemeNote: string,
  designSpeed: CheckRun['designSpeed'],
): CheckRun {
  return {
    id: `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    projectId,
    condition: opt.condition,
    designSpeed,
    requiredSD: opt.requiredSD,
    stationInterval: opt.stationInterval,
    finInterval: opt.finInterval,
    fogVisibility: opt.condition === 'fog' ? (opt.fogVisibility ?? 100) : null,
    startedAt: Date.now(),
    elapsedMs: Math.round(batch.elapsedMs),
    stationCount: batch.results.length,
    results: batch.results,
    schemeNote,
  };
}
