/**
 * 平面线形解算: 交点法(JD) + 圆曲线 + 对称缓和曲线(回旋线)
 * 桩号沿实际线位弧长累计, 自动计入切曲差改正。
 */
import {
  angleDiff,
  azimuthBetween,
  distance,
  spiralLocalXY,
  spiralTangentDeflection,
} from './math-utils';
import type {
  HorizontalAlignment,
  HorizontalCurveElement,
  HorizontalPI,
} from '../types';
import type { DesignSpeed } from '../types';

/** 各设计速度缓和曲线最小长度(m), JTG D20-2017 表 7.4.3 */
const MIN_SPIRAL_LENGTH: Record<DesignSpeed, number> = {
  20: 20,
  30: 25,
  40: 35,
  60: 50,
  80: 70,
  100: 85,
  120: 100,
};

export interface HorizontalSolveWarning {
  level: 'error' | 'warn';
  message: string;
  piName?: string;
}

interface CurveComp {
  kind: 'curve';
  s0: number; // ZH
  s1: number; // HZ
  el: HorizontalCurveElement;
  zhX: number;
  zhY: number;
  hzX: number;
  hzY: number;
  az1: number;
  az2: number;
  /** +1 右转(方位角增大), -1 左转 */
  turnSign: number;
}

interface TangentComp {
  kind: 'tangent';
  s0: number;
  s1: number;
  originX: number;
  originY: number;
  /** originX/Y 对应的桩号 */
  originStation: number;
  azimuth: number;
}

type Comp = CurveComp | TangentComp;

export class HorizontalAlignmentModel {
  readonly data: HorizontalAlignment;
  readonly warnings: HorizontalSolveWarning[] = [];
  private comps: Comp[] = [];

  constructor(pis: HorizontalPI[], designSpeed: DesignSpeed, startStation = 0) {
    const w: HorizontalSolveWarning[] = [];
    if (pis.length < 2) {
      throw new Error('平面交点至少需要 2 个');
    }
    const elements: HorizontalCurveElement[] = [];
    const legLen: number[] = [];
    for (let i = 0; i < pis.length - 1; i++) {
      legLen.push(distance(pis[i].x, pis[i].y, pis[i + 1].x, pis[i + 1].y));
      if (legLen[i] < 1e-6) throw new Error(`交点 ${pis[i].name} 与下一点重合`);
    }

    // 逐交点解算曲线要素, 顶点桩号递推(切曲差改正)
    let vertexStation = startStation;
    const vertexStations: number[] = [startStation];
    let prevTh = 0;
    let prevLh = 0;
    let prevHasCurve = false;

    for (let i = 1; i < pis.length - 1; i++) {
      if (prevHasCurve) {
        vertexStation += legLen[i - 1] - (2 * prevTh - prevLh);
      } else {
        vertexStation += legLen[i - 1];
      }
      vertexStations.push(vertexStation);

      const pi = pis[i];
      const az1 = azimuthBetween(pis[i - 1].x, pis[i - 1].y, pi.x, pi.y);
      const az2 = azimuthBetween(pi.x, pi.y, pis[i + 1].x, pis[i + 1].y);
      const delta = angleDiff(az2, az1); // 偏角, 右转为正
      const absDelta = Math.abs(delta);
      const turnSign = delta >= 0 ? 1 : -1;

      if (pi.radius <= 0) {
        prevHasCurve = false;
        continue;
      }
      const R = pi.radius;
      // 缓和曲线长语义: >0 采用人工值; 0 表示不设缓和曲线(纯圆); <0 自动计算
      let Ls: number;
      if (pi.spiralLength > 0) Ls = pi.spiralLength;
      else if (pi.spiralLength === 0) Ls = 0;
      else Ls = MIN_SPIRAL_LENGTH[designSpeed];
      // 保证圆曲线段 Ly = R·Δ - Ls 非负(规范要求 Ly 不小于一定长度, 这里底线取 0)
      const maxLs = R * absDelta;
      if (Ls > maxLs) {
        Ls = Math.max(0, Math.floor(maxLs * 10) / 10);
        w.push({
          level: 'warn',
          piName: pi.name,
          message: `${pi.name}: 偏角较小, 缓和曲线长自动缩短为 ${Ls.toFixed(1)}m`,
        });
      }

      const beta0 = Ls / (2 * R);
      let p = 0;
      let q = 0;
      if (Ls > 0) {
        const s0 = spiralLocalXY(Ls, Ls, R);
        p = s0.y - R * (1 - Math.cos(beta0));
        q = s0.x - R * Math.sin(beta0);
      }
      const Th = q + (R + p) * Math.tan(absDelta / 2);
      const Lh = R * absDelta + Ls;
      const Ly = R * absDelta - Ls;

      if (Th > legLen[i - 1] || (i < pis.length - 2 && Th > legLen[i])) {
        w.push({
          level: 'error',
          piName: pi.name,
          message: `${pi.name}: 切线长 ${Th.toFixed(1)}m 大于相邻交点间距, 曲线重叠`,
        });
      }
      if (Ly < 0) {
        w.push({ level: 'error', piName: pi.name, message: `${pi.name}: 圆曲线长度为负` });
      }

      const zh = vertexStation - Th;
      const el: HorizontalCurveElement = {
        piIndex: i,
        piName: pi.name,
        radius: R,
        spiralIn: Ls,
        spiralOut: Ls,
        deflection: delta,
        centralAngle: absDelta - Ls / R,
        tangent: Th,
        curveLength: Lh,
        zhStation: zh,
        hyStation: zh + Ls,
        qzStation: zh + Lh / 2,
        yhStation: zh + Lh - Ls,
        hzStation: zh + Lh,
      };
      elements.push(el);
      prevTh = Th;
      prevLh = Lh;
      prevHasCurve = true;
    }
    // 末交点桩号(仅用于递推完整性)
    if (prevHasCurve) {
      vertexStation += legLen[legLen.length - 1] - (2 * prevTh - prevLh);
    } else {
      vertexStation += legLen[legLen.length - 1];
    }

    // 全线弧长: 无曲线时为导线长; 有曲线时 = 末曲线 HZ 桩号 + HZ 后剩余直线
    const totalLength =
      elements.length === 0
        ? startStation + legLen.reduce((a, b) => a + b, 0)
        : elements[elements.length - 1].hzStation +
          (legLen[legLen.length - 1] - elements[elements.length - 1].tangent);

    this.data = {
      pis: pis.map((p) => ({ ...p })),
      startStation,
      totalLength,
      elements,
    };
    this.warnings = w;
    this.buildComps(elements, pis, legLen, startStation);
  }

  private buildComps(
    elements: HorizontalCurveElement[],
    pis: HorizontalPI[],
    legLen: number[],
    startStation: number,
  ): void {
    const comps: Comp[] = [];
    let cursorStation = startStation;
    let cursorX = pis[0].x;
    let cursorY = pis[0].y;

    const pushTangent = (endStation: number, az: number) => {
      if (endStation - cursorStation > 1e-9) {
        comps.push({
          kind: 'tangent',
          s0: cursorStation,
          s1: endStation,
          originX: cursorX,
          originY: cursorY,
          originStation: cursorStation,
          azimuth: az,
        });
      }
    };

    // 无曲线: 逐导线建立直线组件, 顶点桩号即导线长累计
    if (elements.length === 0) {
      let st = startStation;
      for (let i = 0; i < pis.length - 1; i++) {
        const az = azimuthBetween(pis[i].x, pis[i].y, pis[i + 1].x, pis[i + 1].y);
        const end = st + legLen[i];
        comps.push({
          kind: 'tangent',
          s0: st,
          s1: end,
          originX: pis[i].x,
          originY: pis[i].y,
          originStation: st,
          azimuth: az,
        });
        st = end;
      }
      this.comps = comps;
      return;
    }

    for (const el of elements) {
      const i = el.piIndex;
      const az1 = azimuthBetween(pis[i - 1].x, pis[i - 1].y, pis[i].x, pis[i].y);
      const az2 = azimuthBetween(pis[i].x, pis[i].y, pis[i + 1].x, pis[i + 1].y);
      // ZH 点: 自 PI 沿来向切线退回 Th
      const zhX = pis[i].x - el.tangent * Math.sin(az1);
      const zhY = pis[i].y - el.tangent * Math.cos(az1);
      const hzX = pis[i].x + el.tangent * Math.sin(az2);
      const hzY = pis[i].y + el.tangent * Math.cos(az2);

      pushTangent(el.zhStation, az1);
      const comp: CurveComp = {
        kind: 'curve',
        s0: el.zhStation,
        s1: el.hzStation,
        el,
        zhX,
        zhY,
        hzX,
        hzY,
        az1,
        az2,
        turnSign: el.deflection >= 0 ? 1 : -1,
      };
      comps.push(comp);
      cursorStation = el.hzStation;
      cursorX = hzX;
      cursorY = hzY;
    }

    // 末端直线
    const endAz = azimuthBetween(
      pis[pis.length - 2].x,
      pis[pis.length - 2].y,
      pis[pis.length - 1].x,
      pis[pis.length - 1].y,
    );
    pushTangent(this.data.totalLength, endAz);
    this.comps = comps;
  }

  /** 桩号 -> 平面坐标/方位角/曲率 */
  evalAt(station: number): { x: number; y: number; azimuth: number; curvature: number } {
    const s = Math.max(this.data.startStation, Math.min(this.data.totalLength, station));
    for (const c of this.comps) {
      if (s < c.s0 - 1e-9 || s > c.s1 + 1e-9) continue;
      if (c.kind === 'tangent') {
        const t = s - c.originStation;
        return {
          x: c.originX + t * Math.sin(c.azimuth),
          y: c.originY + t * Math.cos(c.azimuth),
          azimuth: c.azimuth,
          curvature: 0,
        };
      }
      return this.evalCurve(c, s);
    }
    const last = this.comps[this.comps.length - 1];
    const t = s - (last as TangentComp).originStation;
    return {
      x: (last as TangentComp).originX + t * Math.sin((last as TangentComp).azimuth),
      y: (last as TangentComp).originY + t * Math.cos((last as TangentComp).azimuth),
      azimuth: (last as TangentComp).azimuth,
      curvature: 0,
    };
  }

  private evalCurve(c: CurveComp, s: number) {
    const { el } = c;
    const R = el.radius;
    const Ls = el.spiralIn;
    const Lh = el.curveLength;
    const l = s - c.s0; // 自 ZH 弧长
    const turn = c.turnSign; // +1 右
    const leftSign = -turn; // 曲率符号: 左偏为正
    // 内侧水平方向: 右转(turn=+1)时方位角 +90°, 左转时 -90°
    const sideAz1 = c.az1 + turn * (Math.PI / 2);
    const ux = Math.sin(c.az1);
    const uy = Math.cos(c.az1);
    const sx = Math.sin(sideAz1);
    const sy = Math.cos(sideAz1);

    // 1) 入口缓和曲线
    if (Ls > 0 && l <= Ls + 1e-9) {
      const loc = spiralLocalXY(l, Ls, R);
      const tau = spiralTangentDeflection(l, Ls, R);
      return {
        x: c.zhX + loc.x * ux + loc.y * sx,
        y: c.zhY + loc.x * uy + loc.y * sy,
        azimuth: c.az1 + turn * tau,
        curvature: (leftSign * l) / (Ls * R),
      };
    }

    // 2) 圆曲线
    const Ly = Lh - 2 * Ls;
    if (l <= Ls + Ly + 1e-9) {
      // 局部坐标系下圆心与圆心角; 纯圆(Ls=0)直接以 ZH(=ZY) 为局部原点
      let cx: number;
      let cy: number;
      let beta0: number;
      if (Ls === 0) {
        cx = 0;
        cy = R;
        beta0 = 0;
      } else {
        const hy = spiralLocalXY(Ls, Ls, R);
        beta0 = Ls / (2 * R);
        cx = hy.x - R * Math.sin(beta0);
        cy = hy.y + R * Math.cos(beta0);
      }
      const phi = beta0 + (l - Ls) / R;
      const lx = cx + R * Math.sin(phi);
      const ly = cy - R * Math.cos(phi);
      return {
        x: c.zhX + lx * ux + ly * sx,
        y: c.zhY + lx * uy + ly * sy,
        azimuth: c.az1 + turn * phi,
        curvature: leftSign / R,
      };
    }

    // 3) 出口缓和曲线(自 HZ 反向); 纯圆 Ls=0 时不应进入此分支, 保险起见走圆心公式
    if (Ls === 0) {
      const cx = 0;
      const cy = R;
      const phi = l / R;
      const lx = cx + R * Math.sin(phi);
      const ly = cy - R * Math.cos(phi);
      return {
        x: c.zhX + lx * ux + ly * sx,
        y: c.zhY + lx * uy + ly * sy,
        azimuth: c.az1 + turn * phi,
        curvature: leftSign / R,
      };
    }
    const lp = Lh - l; // 距 HZ 的反向弧长
    const loc = spiralLocalXY(lp, Ls, R);
    const tau = spiralTangentDeflection(lp, Ls, R);
    const sideAz2 = c.az2 + turn * (Math.PI / 2);
    const ux2 = Math.sin(c.az2);
    const uy2 = Math.cos(c.az2);
    const sx2 = Math.sin(sideAz2);
    const sy2 = Math.cos(sideAz2);
    return {
      x: c.hzX - loc.x * ux2 + loc.y * sx2,
      y: c.hzY - loc.x * uy2 + loc.y * sy2,
      azimuth: c.az2 - turn * tau,
      curvature: (leftSign * lp) / (Ls * R),
    };
  }

  /** 全线等间距采样(用于渲染/加密计算) */
  sample(interval: number): { station: number; x: number; y: number; azimuth: number; curvature: number }[] {
    interface SamplePoint {
      station: number;
      x: number;
      y: number;
      azimuth: number;
      curvature: number;
    }
    const out: SamplePoint[] = [];
    const n = Math.ceil((this.data.totalLength - this.data.startStation) / interval);
    for (let i = 0; i <= n; i++) {
      const s = this.data.startStation + Math.min(i * interval, this.data.totalLength - this.data.startStation);
      out.push({ station: s, ...this.evalAt(s) });
    }
    return out;
  }
}
