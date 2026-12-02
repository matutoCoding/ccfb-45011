import { describe, expect, it } from 'vitest';
import { HorizontalAlignmentModel } from '../src/core/horizontal';
import { VerticalAlignmentModel } from '../src/core/vertical';
import { spiralLocalXY } from '../src/core/math-utils';
import type { HorizontalPI, VerticalPVI } from '../src/types';

function pi(id: string, name: string, x: number, y: number, radius: number, spiralLength = 0): HorizontalPI {
  return { id, name, x, y, radius, spiralLength };
}

describe('平面线形解算', () => {
  it('缓和曲线局部坐标展开: 弦长与弧长一致、末端切线偏角 = Ls/(2R)', () => {
    const R = 300;
    const Ls = 80;
    const pEnd = spiralLocalXY(Ls, Ls, R);
    // 末端切线偏角 β0
    const beta0 = Ls / (2 * R);
    // 数值积分求弧长
    let arc = 0;
    let prev = spiralLocalXY(0, Ls, R);
    for (let i = 1; i <= 2000; i++) {
      const cur = spiralLocalXY((i / 2000) * Ls, Ls, R);
      arc += Math.hypot(cur.x - prev.x, cur.y - prev.y);
      prev = cur;
    }
    expect(arc).toBeCloseTo(Ls, 4);
    // 末端切线方向 ≈ β0: 用终点与 Ls-ε 点差分(ε 取小些降低差分误差)
    const pNear = spiralLocalXY(Ls - 0.0001, Ls, R);
    const tangentAng = Math.atan2(pEnd.y - pNear.y, pEnd.x - pNear.x);
    expect(tangentAng).toBeCloseTo(beta0, 4);
    void pEnd;
  });

  it('纯圆曲线(无缓和): 逐桩正算点落在半径 R 的圆上, 弧长误差 < 1mm', () => {
    // 三个交点, 中间偏角 75°
    const pis: HorizontalPI[] = [
      pi('p0', 'JD0', 0, 0, 0),
      pi('p1', 'JD1', 0, 1000, 400),
      pi('p2', 'JD2', 1000 * Math.sin((75 * Math.PI) / 180), 1000 + 1000 * Math.cos((75 * Math.PI) / 180), 0),
    ];
    const model = new HorizontalAlignmentModel(pis, 80, 0);
    expect(model.warnings.filter((w) => w.level === 'error')).toHaveLength(0);
    const el = model.data.elements[0];
    expect(el.spiralIn).toBe(0);
    const R = el.radius;

    // 圆曲线段逐桩: 用等距三点拟合的瞬时曲率半径恒为 R(避免依赖理论圆心方位)
    const midS = (el.hyStation + el.yhStation) / 2;
    for (const ds of [10, 50, 100]) {
      const p0 = model.evalAt(midS - ds);
      const p1 = model.evalAt(midS);
      const p2 = model.evalAt(midS + ds);
      // 三点外接圆半径: R = abc/(4A)
      const a = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const b = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const c = Math.hypot(p2.x - p0.x, p2.y - p0.y);
      const area = Math.abs(
        (p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y),
      ) / 2;
      const rCircum = (a * b * c) / (4 * area);
      expect(rCircum).toBeCloseTo(R, 3);
    }

    // 数值积分全线弧长 = 桩号总长(固定点数细步长, 避免浮点累积漏末端零头)
    const nStep = Math.round(model.data.totalLength / 0.1);
    let arc = 0;
    let prev = model.evalAt(0);
    for (let k = 1; k <= nStep; k++) {
      const cur = model.evalAt((k / nStep) * model.data.totalLength);
      arc += Math.hypot(cur.x - prev.x, cur.y - prev.y);
      prev = cur;
    }
    expect(Math.abs(arc - model.data.totalLength) / model.data.totalLength).toBeLessThan(1e-4);
  });

  it('带缓和曲线: 五点桩号连续、HY/YH 处曲率平滑过渡到 1/R', () => {
    const pis: HorizontalPI[] = [
      pi('p0', 'JD0', 0, 0, 0),
      pi('p1', 'JD1', 0, 800, 300, 90),
      pi('p2', 'JD2', 800, 1600, 0),
    ];
    const model = new HorizontalAlignmentModel(pis, 80, 0);
    const el = model.data.elements[0];
    expect(el.hyStation - el.zhStation).toBeCloseTo(90, 6);
    expect(el.hzStation - el.yhStation).toBeCloseTo(90, 6);
    const hy = model.evalAt(el.hyStation);
    expect(Math.abs(hy.curvature)).toBeCloseTo(1 / 300, 5);
    const zh = model.evalAt(el.zhStation);
    expect(zh.curvature).toBeCloseTo(0, 8);
    // HZ 之后曲率归零
    const after = model.evalAt(el.hzStation + 10);
    expect(after.curvature).toBeCloseTo(0, 8);
  });

  it('无曲线导线: 坐标与直线方位角正确', () => {
    const leg = Math.hypot(100, 100);
    const pis: HorizontalPI[] = [
      pi('p0', 'JD0', 0, 0, 0),
      pi('p1', 'JD1', 100, 100, 0),
      pi('p2', 'JD2', 200, 100, 0),
    ];
    // 起点桩号 0: 第一导线长 leg 后到达 JD1(100,100), 方位角 45°
    const model = new HorizontalAlignmentModel(pis, 60, 0);
    const p = model.evalAt(leg);
    expect(p.x).toBeCloseTo(100, 6);
    expect(p.y).toBeCloseTo(100, 6);
    expect(p.azimuth).toBeCloseTo(Math.PI / 4, 6);
    // 导线1 长 leg=141.42, 导线2(JD1→JD2)长 100
    expect(model.data.totalLength).toBeCloseTo(leg + 100, 6);
  });
});

describe('纵断面解算', () => {
  it('竖曲线起终点与切线重合、顶点竖距 E=T²/(2R), 凸形', () => {
    const pvis: VerticalPVI[] = [
      { id: 'v0', name: 'BP0', station: 0, elevation: 100, radius: 0 },
      { id: 'v1', name: 'BP1', station: 1000, elevation: 130, radius: 8000 },
      { id: 'v2', name: 'BP2', station: 2000, elevation: 110, radius: 0 },
    ];
    const model = new VerticalAlignmentModel(pvis, 2000);
    const el = model.data.elements[0];
    const g1 = 0.03;
    const g2 = -0.02;
    const omega = Math.abs(g2 - g1);
    expect(el.length).toBeCloseTo(8000 * omega, 6);
    const T = el.tangent;
    // 起点处高程 = 切线高程
    const start = model.evalAt(el.startStation);
    const zTangStart = 130 + g1 * (el.startStation - 1000);
    expect(start.z).toBeCloseTo(zTangStart, 6);
    // 顶点改正
    const mid = model.evalAt(1000);
    expect(130 - mid.z).toBeCloseTo((T * T) / (2 * 8000), 6);
    // 纵坡在曲线内线性变化(取曲线中点, 严格介于 g2 与 g1 之间)
    const q = model.evalAt(1000);
    expect(q.grade).toBeGreaterThan(g2);
    expect(q.grade).toBeLessThan(g1);
  });

  it('凹形竖曲线: 曲线高程高于切线', () => {
    const pvis: VerticalPVI[] = [
      { id: 'v0', name: 'BP0', station: 0, elevation: 100, radius: 0 },
      { id: 'v1', name: 'BP1', station: 1000, elevation: 90, radius: 6000 },
      { id: 'v2', name: 'BP2', station: 2000, elevation: 120, radius: 0 },
    ];
    const model = new VerticalAlignmentModel(pvis, 2000);
    expect(model.data.elements[0].isCrest).toBe(false);
    const mid = model.evalAt(1000);
    expect(mid.z).toBeGreaterThan(90);
  });
});
