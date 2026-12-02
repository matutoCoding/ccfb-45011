/**
 * 示例数据生成: 10km 山区高速, 含多个急弯(含小半径圆曲线)与凹/凸竖曲线。
 * 全部确定性生成, 便于复现与回归。
 */
import type {
  CrossSectionTemplate,
  DEMData,
  HorizontalPI,
  VerticalPVI,
} from '../types';
import { generateMountainTerrain } from './dem';
import { buildStandardTemplate } from './cross-section';
import { uid } from './math-utils';

export interface SampleRoute {
  horizontalPIs: HorizontalPI[];
  verticalPVIs: VerticalPVI[];
  crossSections: CrossSectionTemplate[];
  dem: DEMData;
  designSpeed: import('../types').DesignSpeed;
  totalLength: number;
}

/**
 * 生成 10km 山区路线。
 * 平面: 沿北方向布设, 5 个交点形成 4 个平曲线, 其中 2 个为小半径急弯(R=150/200)。
 * 纵断: 起伏纵坡 + 凸形/凹形竖曲线交替, 含 2 处凹形竖曲线。
 */
export function generateSampleRoute(): SampleRoute {
  // ---- 平面交点(测量坐标, 主线沿 +y 北方向) ----
  const horizontalPIs: HorizontalPI[] = [
    { id: uid('pi'), name: 'JD0', x: 0, y: 0, radius: 0, spiralLength: 0 },
    // 急弯1: R=150 右偏
    { id: uid('pi'), name: 'JD1', x: 0, y: 1800, radius: 150, spiralLength: -1 },
    // 缓弯 R=400
    { id: uid('pi'), name: 'JD2', x: 700, y: 3400, radius: 400, spiralLength: -1 },
    // 急弯2: R=200 左偏(向回折)
    { id: uid('pi'), name: 'JD3', x: 400, y: 5200, radius: 200, spiralLength: -1 },
    // 中弯 R=300
    { id: uid('pi'), name: 'JD4', x: 1100, y: 6900, radius: 300, spiralLength: -1 },
    // 急弯3: R=180
    { id: uid('pi'), name: 'JD5', x: 600, y: 8400, radius: 180, spiralLength: -1 },
    { id: uid('pi'), name: 'JD6', x: 1300, y: 10100, radius: 0, spiralLength: 0 },
  ];

  // ---- 纵断变坡点(桩号-高程), 含凹形竖曲线 ----
  const verticalPVIs: VerticalPVI[] = [
    { id: uid('pvi'), name: 'BP0', station: 0, elevation: 620, radius: 0 },
    // 凸形 R=12000
    { id: uid('pvi'), name: 'BP1', station: 1500, elevation: 665, radius: 12000 },
    // 凹形 R=8000(下坡转上坡)
    { id: uid('pvi'), name: 'BP2', station: 3100, elevation: 610, radius: 8000 },
    // 凸形 R=10000
    { id: uid('pvi'), name: 'BP3', station: 4700, elevation: 680, radius: 10000 },
    // 凹形 R=9000
    { id: uid('pvi'), name: 'BP4', station: 6300, elevation: 625, radius: 9000 },
    // 凸形 R=11000
    { id: uid('pvi'), name: 'BP5', station: 7900, elevation: 690, radius: 11000 },
    // 凹形 R=8500
    { id: uid('pvi'), name: 'BP6', station: 9300, elevation: 640, radius: 8500 },
    { id: uid('pvi'), name: 'BP7', station: 10500, elevation: 675, radius: 0 },
  ];

  // ---- 横断面: 挖方段(急弯, 视距不足高发)与填方段交替 ----
  const crossSections: CrossSectionTemplate[] = [
    // 急弯1 挖方(0-2400): 内侧边坡近, 制造视距不足
    buildStandardTemplate({
      id: uid('xs'), name: '挖方段A(急弯)', startStation: 0, endStation: 2400,
      laneWidth: 3.75, laneCount: 2, shoulderWidth: 2.5, barrierHeight: 1.1,
      medianWidth: 2.0, medianGreenHeight: 0.7, cutSlopeHeight: 8, cutSlopeRatio: 0.6,
      superelevation: 0.06, isCut: true,
    }),
    // 一般挖方(2400-5200)
    buildStandardTemplate({
      id: uid('xs'), name: '挖方段B', startStation: 2400, endStation: 5200,
      laneWidth: 3.75, laneCount: 2, shoulderWidth: 2.5, barrierHeight: 1.0,
      medianWidth: 2.0, medianGreenHeight: 0.6, cutSlopeHeight: 8, cutSlopeRatio: 0.75,
      superelevation: 0.04, isCut: true,
    }),
    // 填方段(5200-7600)
    buildStandardTemplate({
      id: uid('xs'), name: '填方段A', startStation: 5200, endStation: 7600,
      laneWidth: 3.75, laneCount: 2, shoulderWidth: 3.0, barrierHeight: 1.1,
      medianWidth: 2.0, medianGreenHeight: 0.6, cutSlopeHeight: 8, cutSlopeRatio: 1.5,
      superelevation: 0.03, isCut: false,
    }),
    // 急弯挖方(7600-10500)
    buildStandardTemplate({
      id: uid('xs'), name: '挖方段C(急弯)', startStation: 7600, endStation: 10800,
      laneWidth: 3.75, laneCount: 2, shoulderWidth: 2.5, barrierHeight: 1.1,
      medianWidth: 2.0, medianGreenHeight: 0.7, cutSlopeHeight: 8, cutSlopeRatio: 0.6,
      superelevation: 0.06, isCut: true,
    }),
  ];

  // ---- DEM 山区地形(覆盖路线走廊, 格网 10m) ----
  const dem = generateMountainTerrain({
    originX: -600,
    originY: -400,
    cellSize: 10,
    cols: 260,
    rows: 1120,
    baseElevation: 600,
    relief: 90,
    seed: 20260601,
  }).data;

  return {
    horizontalPIs,
    verticalPVIs,
    crossSections,
    dem,
    designSpeed: 80,
    totalLength: 10500,
  };
}
