/**
 * 纵断面解算: 变坡点(PVI) + 二次抛物线竖曲线
 * 竖曲线长度 L = R·|ω|, 切线 T = L/2, 竖距 y = x²/(2R)
 */
import { clamp, lerp } from './math-utils';
import type { VerticalAlignment, VerticalCurveElement, VerticalPVI } from '../types';

export class VerticalAlignmentModel {
  readonly data: VerticalAlignment;

  constructor(pvis: VerticalPVI[], totalLength: number) {
    if (pvis.length < 2) throw new Error('纵断面变坡点至少需要 2 个');
    const sorted = [...pvis].sort((a, b) => a.station - b.station);
    const elements: VerticalCurveElement[] = [];

    for (let i = 1; i < sorted.length - 1; i++) {
      const p0 = sorted[i - 1];
      const p1 = sorted[i];
      const p2 = sorted[i + 1];
      const g1 = (p1.elevation - p0.elevation) / (p1.station - p0.station);
      const g2 = (p2.elevation - p1.elevation) / (p2.station - p1.station);
      const omega = g2 - g1;
      if (p1.radius <= 0 || Math.abs(omega) < 1e-12) continue;
      const L = p1.radius * Math.abs(omega);
      const T = L / 2;
      elements.push({
        pviIndex: i,
        radius: p1.radius,
        gradeIn: g1,
        gradeOut: g2,
        omega,
        length: L,
        tangent: T,
        isCrest: omega < 0,
        startStation: p1.station - T,
        endStation: p1.station + T,
        pviElevation: p1.elevation,
      });
    }

    this.data = {
      pvis: sorted.map((p) => ({ ...p })),
      elements,
      totalLength,
    };
  }

  /** 桩号 -> 设计高程/纵坡 */
  evalAt(station: number): { z: number; grade: number } {
    const p = this.data.pvis;
    const s = clamp(station, p[0].station, p[p.length - 1].station);

    // 竖曲线范围内: 以入坡切线 g1 为基准, 竖距 y = x²/(2R), x 为距曲线起点(VC)的距离
    const el = this.data.elements.find((e) => s >= e.startStation && s <= e.endStation);
    if (el) {
      const x = s - el.startStation; // 距竖曲线起点
      const offset = (x * x) / (2 * el.radius);
      // 切线高程: VC 点高程 = PVI 高程 - g1·T
      const pvi = p[el.pviIndex];
      const vcElev = el.pviElevation - el.gradeIn * el.tangent;
      const zTangent = vcElev + el.gradeIn * x;
      const z = el.isCrest ? zTangent - offset : zTangent + offset;
      const grade = el.gradeIn + (el.omega / el.length) * x;
      return { z, grade };
    }

    // 直坡段
    for (let i = 0; i < p.length - 1; i++) {
      if (s <= p[i + 1].station) {
        const t = (s - p[i].station) / (p[i + 1].station - p[i].station);
        const g = (p[i + 1].elevation - p[i].elevation) / (p[i + 1].station - p[i].station);
        return { z: lerp(p[i].elevation, p[i + 1].elevation, t), grade: g };
      }
    }
    const last = p[p.length - 1];
    return { z: last.elevation, grade: 0 };
  }

  /** 直线插值高程(用于测试/对比) */
  tangentElevation(station: number): number {
    const p = this.data.pvis;
    const s = clamp(station, p[0].station, p[p.length - 1].station);
    for (let i = 0; i < p.length - 1; i++) {
      if (s <= p[i + 1].station) {
        const t = (s - p[i].station) / (p[i + 1].station - p[i].station);
        return lerp(p[i].elevation, p[i + 1].elevation, t);
      }
    }
    return p[p.length - 1].elevation;
  }
}
