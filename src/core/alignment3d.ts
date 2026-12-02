/**
 * 三维路线: 平面 + 纵断面组合, 输出逐桩局部标架与横偏世界坐标
 */
import type { AlignmentFrame } from '../types';
import type { HorizontalAlignmentModel } from './horizontal';
import type { VerticalAlignmentModel } from './vertical';

export class Alignment3D {
  constructor(
    readonly horizontal: HorizontalAlignmentModel,
    readonly vertical: VerticalAlignmentModel,
  ) {}

  get length(): number {
    return this.horizontal.data.totalLength;
  }

  /** 桩号局部标架 */
  frameAt(station: number): AlignmentFrame {
    const h = this.horizontal.evalAt(station);
    const v = this.vertical.evalAt(station);
    // 左侧水平法向: 方位角 a 左转 90° -> (-cos a, sin a)
    const normalX = -Math.cos(h.azimuth);
    const normalY = Math.sin(h.azimuth);
    return {
      station,
      x: h.x,
      y: h.y,
      z: v.z,
      azimuth: h.azimuth,
      grade: v.grade,
      curvature: h.curvature,
      normalX,
      normalY,
    };
  }

  /** 横偏 + 高差 -> 测量坐标 */
  worldPoint(frame: AlignmentFrame, offset: number, dz: number): { x: number; y: number; z: number } {
    return {
      x: frame.x + frame.normalX * offset,
      y: frame.y + frame.normalY * offset,
      z: frame.z + dz,
    };
  }

  /** 等间距标架采样 */
  sampleFrames(interval: number): AlignmentFrame[] {
    const frames: AlignmentFrame[] = [];
    const n = Math.ceil((this.length - this.horizontal.data.startStation) / interval);
    for (let i = 0; i <= n; i++) {
      const s = Math.min(
        this.horizontal.data.startStation + i * interval,
        this.length,
      );
      frames.push(this.frameAt(s));
    }
    return frames;
  }
}
