import { describe, expect, it } from 'vitest';
import { HorizontalAlignmentModel } from '../src/core/horizontal';
import { VerticalAlignmentModel } from '../src/core/vertical';
import { Alignment3D } from '../src/core/alignment3d';
import { CrossSectionModel, buildStandardTemplate } from '../src/core/cross-section';
import { runCheckBatch, type SightCheckOptions } from '../src/core/sight';
import { circularSightDistance, crestSightDistance, requiredClearance } from '../src/core/norm-formulas';
import type { CrossSectionTemplate, HorizontalPI, VerticalPVI } from '../src/types';

/** 造一条直线+长圆曲线(无缓和)的平面线 */
function makeCircularRoute(R: number, centralAngleDeg: number) {
  const lead = 800;
  const tail = 800;
  const delta = (centralAngleDeg * Math.PI) / 180;
  const T = R * Math.tan(delta / 2);
  const leg = lead + T;
  const pis: HorizontalPI[] = [
    { id: 'a', name: 'JD0', x: 0, y: 0, radius: 0, spiralLength: 0 },
    { id: 'b', name: 'JD1', x: 0, y: leg, radius: R, spiralLength: 0 },
    { id: 'c', name: 'JD2', x: leg * Math.sin(delta), y: leg + leg * Math.cos(delta), radius: 0, spiralLength: 0 },
  ];
  const h = new HorizontalAlignmentModel(pis, 80, 0);
  const el = h.data.elements[0];
  void tail;
  return { h, el, curveStart: el.zhStation, curveEnd: el.hzStation, total: h.data.totalLength };
}

function flatVertical(total: number, elev = 500): VerticalAlignmentModel {
  const pvis: VerticalPVI[] = [
    { id: 'v0', name: 'BP0', station: 0, elevation: elev, radius: 0 },
    { id: 'v1', name: 'BP1', station: total, elevation: elev, radius: 0 },
  ];
  return new VerticalAlignmentModel(pvis, total);
}

/**
 * 可控挡墙模板: 车道面(横偏 ±eyeOffset 附近)之外, 在指定横偏 wallOffset 处
 * 立一道足够高的垂直墙, 形成精确已知的横向净距 m = wallOffset - eyeOffset。
 */
/**
 * 可控挡墙模板(适配右偏曲线):
 * 本系统法线 normal=(-cos az, sin az) 指向负横偏; 右偏曲线(曲率<0)内侧恰为负横偏侧。
 * 故在负横偏 wallOffset 处立 0.3m 厚高墙 -> 净距 m = |wallOffset| - eyeOffset;
 * 正横偏侧(外侧)保持开阔低地, 不产生遮挡。
 */
function wallTemplate(end: number, wallOffsetAbs: number, wallHeight = 30): CrossSectionTemplate {
  const w = Math.abs(wallOffsetAbs);
  // 内侧(负横偏): 路面 -> 垂直薄墙(墙面 -w 到墙背 -w-0.05 同为高墙) -> 远处深挖地面。
  // 墙背与远端低地之间用墙顶高度的水平台地连接, 避免出现横穿视线路径的高斜坡。
  const left = [
    { offset: -(w + 20), dz: -8, kind: 'terrain' as const },
    { offset: -(w + 20), dz: wallHeight, kind: 'terrain' as const },
    { offset: -(w + 0.05), dz: wallHeight, kind: 'slope' as const },
    { offset: -w, dz: 0, kind: 'slope' as const },
    { offset: -1.0, dz: 0, kind: 'road' as const },
  ].sort((a, b) => b.offset - a.offset);
  // 外侧(正横偏): 开阔
  const right = [
    { offset: 1.0, dz: 0, kind: 'road' as const },
    { offset: 7.5, dz: -0.05, kind: 'shoulder' as const },
    { offset: 15, dz: -1, kind: 'terrain' as const },
    { offset: 30, dz: -5, kind: 'terrain' as const },
  ].sort((a, b) => a.offset - b.offset);
  return {
    id: 'wall',
    name: '内侧挡墙',
    startStation: 0,
    endStation: end + 100,
    left,
    right,
    crossfallLeft: 0,
    crossfallRight: 0,
  };
}

/** 无侧向遮挡的平直宽路面模板(供竖曲线测试): 路面本身延至 ±30m */
function flatRoadTemplate(end: number): CrossSectionTemplate {
  const mk = (dir: 1 | -1) => {
    const pts = [
      { offset: dir * 1.0, dz: 0, kind: 'road' as const },
      { offset: dir * 15, dz: -0.05, kind: 'road' as const },
      { offset: dir * 30, dz: -0.1, kind: 'road' as const },
    ];
    return dir === -1 ? pts.sort((a, b) => b.offset - a.offset) : pts.sort((a, b) => a.offset - b.offset);
  };
  return {
    id: 'flat', name: '平直宽路面', startStation: 0, endStation: end + 100,
    left: mk(-1), right: mk(1), crossfallLeft: 0, crossfallRight: 0,
  };
}

const baseOpts: SightCheckOptions = {
  condition: 'day',
  requiredSD: 110,
  stationInterval: 10,
  finInterval: 2,
  // 右偏曲线(曲率<0)内侧为负横偏; 驾驶员置于内侧车道 -3.0
  eyeLaneOffset: -3.0,
  targetLaneOffset: -3.0,
  includeDEM: false,
};

describe('视距引擎精度对标(核心指标: 与规范公式误差 < 1m)', () => {
  it('圆曲线+挡墙: 引擎可用视距 vs 横净距解析解, 多半径误差均 < 1m', () => {
    // 每个工况: 给定 R 与"目标视距 S", 由规范式反算所需净距 m, 再把挡墙放在该净距处。
    // 引擎独立用三维鳍面法求视距, 两者误差应 < 1m。
    const cases = [
      { R: 250, angle: 80, targetSD: 60 },
      { R: 400, angle: 70, targetSD: 80 },
      { R: 700, angle: 60, targetSD: 100 },
      { R: 1000, angle: 50, targetSD: 120 },
    ];
    const eyeOff = Math.abs(baseOpts.eyeLaneOffset); // 3.0
    for (const c of cases) {
      // 净距 m = R(1-cos(S/2R)); 墙临路面横偏 = -(eyeOff + m)
      const m = requiredClearance(c.R, c.targetSD);
      const wallOffsetAbs = eyeOff + m;
      const { h, total, curveStart, curveEnd } = makeCircularRoute(c.R, c.angle);
      const v = flatVertical(total);
      const align = new Alignment3D(h, v);
      const xs = new CrossSectionModel([wallTemplate(total, wallOffsetAbs)]);
      const batch = runCheckBatch(align, xs, null, baseOpts);
      const normSD = circularSightDistance(c.R, m);

      // 弯道中部桩号(远离起终点过渡段, 解析公式适用)
      const midStations = [0.45, 0.5, 0.55].map(
        (f) => curveStart + (curveEnd - curveStart) * f,
      );
      for (const st of midStations) {
        const r = batch.results.find((x) => Math.abs(x.station - st) < baseOpts.stationInterval / 2);
        expect(r, `R=${c.R} 桩号${st} 应有结果`).toBeTruthy();
        if (!r) continue;
        expect(r.obstructionKind, `R=${c.R} st=${r.station} 应为挡墙遮挡`).toBe('cut-slope');
        const err = Math.abs(r.availableSightDistance - normSD);
        expect(
          err,
          `R=${c.R} st=${r.station.toFixed(1)} 引擎=${r.availableSightDistance.toFixed(2)} 规范=${normSD.toFixed(2)} 净距=${m.toFixed(2)}`,
        ).toBeLessThan(1.0);
      }
    }
  });

  it('正算反算自洽: requiredClearance 与 circularSightDistance 互逆', () => {
    const R = 500;
    const S = 120;
    const m = requiredClearance(R, S);
    expect(circularSightDistance(R, m)).toBeCloseTo(S, 6);
  });

  it('边坡放缓/挡墙外移: 横净距增大后视距显著恢复', () => {
    const { h, total, curveStart, curveEnd } = makeCircularRoute(350, 70);
    const v = flatVertical(total);
    const align = new Alignment3D(h, v);
    // 近墙净距 3m vs 远墙净距 9m(墙横偏 = 车道3 + 净距)
    const xsNear = new CrossSectionModel([wallTemplate(total, 3 + 3)]);
    const xsFar = new CrossSectionModel([wallTemplate(total, 3 + 9)]);
    const r1 = runCheckBatch(align, xsNear, null, baseOpts);
    const r2 = runCheckBatch(align, xsFar, null, baseOpts);
    // 只取圆曲线段桩号, 比较其最小可用视距(直线段会达搜索上限, 不参与)
    const inCurve = (x: { station: number }) => x.station > curveStart + 20 && x.station < curveEnd - 20;
    const minSD = (r: { results: { station: number; availableSightDistance: number }[] }) =>
      Math.min(...r.results.filter(inCurve).map((x) => x.availableSightDistance));
    expect(minSD(r2)).toBeGreaterThan(minSD(r1) + 15);
  });

  it('凸形竖曲线: 引擎视距 vs 规范竖曲线公式, 误差 < 1m', () => {
    const L = 3000;
    const pis: HorizontalPI[] = [
      { id: 'a', name: 'JD0', x: 0, y: 0, radius: 0, spiralLength: 0 },
      { id: 'b', name: 'JD1', x: 0, y: L, radius: 0, spiralLength: 0 },
    ];
    const h = new HorizontalAlignmentModel(pis, 80, 0);
    // g1=+3%, g2=-3%, ω=0.06, R=8000 -> Lv=480; 理论视距约 178.6m, 落在搜索范围内
    const pvis: VerticalPVI[] = [
      { id: 'v0', name: 'BP0', station: 0, elevation: 480, radius: 0 },
      { id: 'v1', name: 'BP1', station: 1500, elevation: 525, radius: 8000 },
      { id: 'v2', name: 'BP2', station: 3000, elevation: 480, radius: 0 },
    ];
    const v = new VerticalAlignmentModel(pvis, L);
    const align = new Alignment3D(h, v);
    const xs = new CrossSectionModel([flatRoadTemplate(L)]);
    // 竖曲线对标: 在坡顶正中桩号(1500)校核, 视点置于中线横偏0以消除路拱横向因素
    const batch = runCheckBatch(align, xs, null, {
      ...baseOpts,
      requiredSD: 210,
      stationInterval: 10,
      eyeLaneOffset: 0,
      targetLaneOffset: 0,
    });
    const el = v.data.elements[0];
    const norm = crestSightDistance(el.length, Math.abs(el.omega));
    expect(Number.isFinite(norm)).toBe(true);
    const top = batch.results.find((r) => Math.abs(r.station - 1500) < 0.01)!;
    expect(top.obstructionKind).toBe('crest-curve');
    expect(top.pass).toBe(false);
    expect(Math.abs(top.availableSightDistance - norm)).toBeLessThan(1.0);
  });

  it('直线+无遮挡段: 视距达到搜索上限且判定合格', () => {
    const { h, total } = makeCircularRoute(1000, 20);
    const v = flatVertical(total);
    const align = new Alignment3D(h, v);
    const xs = new CrossSectionModel([flatRoadTemplate(total)]);
    const batch = runCheckBatch(align, xs, null, baseOpts);
    const first = batch.results[0];
    expect(first.pass).toBe(true);
    expect(first.obstructionKind).toBeNull();
  });

  it('标准模板可构建且护栏/边坡点齐全', () => {
    const { total } = makeCircularRoute(400, 40);
    const t = buildStandardTemplate({
      id: 't1', name: '挖方', startStation: 0, endStation: total + 100,
      laneWidth: 3.75, laneCount: 2, shoulderWidth: 2.5, barrierHeight: 1.1,
      medianWidth: 2.0, medianGreenHeight: 0.6, cutSlopeHeight: 8,
      cutSlopeRatio: 0.75, superelevation: 0.04, isCut: true,
    });
    const kinds = new Set([...t.left, ...t.right].map((p) => p.kind));
    expect(kinds.has('barrier')).toBe(true);
    expect(kinds.has('slope')).toBe(true);
    expect(kinds.has('green')).toBe(true);
  });
});
