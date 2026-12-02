/**
 * DEM 规则格网地形: 双线性插值取高; 附山区地形生成器(测试数据用)
 */
import { clamp } from './math-utils';
import type { DEMData } from '../types';

export class DEMModel {
  constructor(readonly data: DEMData) {}

  /** 测量坐标 -> 地形高程(m), 格网外返回边缘值 */
  heightAt(x: number, y: number): number {
    const { originX, originY, cellSize, cols, rows, heights } = this.data;
    const fx = (x - originX) / cellSize;
    const fy = (y - originY) / cellSize;
    const ix = clamp(Math.floor(fx), 0, cols - 2);
    const iy = clamp(Math.floor(fy), 0, rows - 2);
    const tx = clamp(fx - ix, 0, 1);
    const ty = clamp(fy - iy, 0, 1);
    const i00 = iy * cols + ix;
    const h00 = heights[i00];
    const h10 = heights[i00 + 1];
    const h01 = heights[i00 + cols];
    const h11 = heights[i00 + cols + 1];
    const a = h00 + (h10 - h00) * tx;
    const b = h01 + (h11 - h01) * tx;
    return a + (b - a) * ty;
  }

  /** 序列化为可存储的纯对象(Float64Array -> number[] 由 IndexedDB 结构化克隆直接支持) */
  toJSON(): DEMData {
    return { ...this.data };
  }
}

export interface TerrainGenOptions {
  originX: number;
  originY: number;
  cellSize: number;
  cols: number;
  rows: number;
  /** 基准高程 */
  baseElevation: number;
  /** 山体起伏幅度 */
  relief: number;
  seed: number;
}

/** 确定性伪随机(mulberry32) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 生成多峰山区地形(正弦叠加 + 平滑噪声) */
export function generateMountainTerrain(opt: TerrainGenOptions): DEMModel {
  const { originX, originY, cellSize, cols, rows, baseElevation, relief, seed } = opt;
  const rand = mulberry32(seed);
  // 随机正弦山脊参数
  const ridges = Array.from({ length: 6 }, () => ({
    fx: 0.2 + rand() * 1.6,
    fy: 0.2 + rand() * 1.6,
    px: rand() * Math.PI * 2,
    py: rand() * Math.PI * 2,
    w: 0.5 + rand() * 1.5,
  }));
  const heights = new Float64Array(cols * rows);
  const wX = cols * cellSize;
  const wY = rows * cellSize;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const nx = (i * cellSize) / wX;
      const ny = (j * cellSize) / wY;
      let h = baseElevation;
      for (const r of ridges) {
        h +=
          (relief / ridges.length) *
          Math.sin((nx * r.fx + r.px) * Math.PI) *
          Math.sin((ny * r.fy + r.py) * Math.PI) *
          r.w;
      }
      // 中尺度噪声
      h += relief * 0.08 * Math.sin(nx * 23.7 + seed) * Math.cos(ny * 19.3);
      heights[j * cols + i] = h;
    }
  }
  return new DEMModel({
    id: `dem_${seed}`,
    name: '山区DEM(程序生成)',
    originX,
    originY,
    cellSize,
    cols,
    rows,
    heights,
  });
}
