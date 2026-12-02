/**
 * 全局数据模型 —— 项目 / 线形 / 横断面 / 三维路线 / 校核结果
 * 所有持久化对象均为可结构化克隆的纯数据(无函数),可直接存入 IndexedDB。
 */

/** 设计速度(km/h),对应《公路路线设计规范》JTG D20-2017 停车视距取值 */
export type DesignSpeed = 20 | 30 | 40 | 60 | 80 | 100 | 120;

/** 停车视距规范值(m), JTG D20-2017 表 7.9.2(一般值, 停车视距) */
export const NORM_STOPPING_SIGHT_DISTANCE: Record<DesignSpeed, number> = {
  20: 20,
  30: 30,
  40: 40,
  60: 75,
  80: 110,
  100: 160,
  120: 210,
};

/** 驾驶员视点高(m) / 障碍物高(m), JTG D20-2017 7.9 停车视距规定: 目高1.2, 物高0.1 */
export const EYE_HEIGHT = 1.2;
export const OBJECT_HEIGHT = 0.1;

/** 夜间前照灯: 灯光束扩散角、安装高、光束倾角(JTG 2017 夜间行车视距验算参数) */
export const HEADLIGHT_HEIGHT = 0.8;
export const HEADLIGHT_BEAM_ANGLE_DEG = 1.5;

/** 项目基本信息 */
export interface Project {
  id: string;
  name: string;
  description: string;
  designSpeed: DesignSpeed;
  /** 逐桩间距(m) */
  stationInterval: number;
  /** 视线检测断面(鳍面)间距(m), 精度核心参数 */
  finInterval: number;
  createdAt: number;
  updatedAt: number;
}

/** 平面交点(JD)输入 */
export interface HorizontalPI {
  id: string;
  name: string;
  /** 交点 X(测量坐标系, m) */
  x: number;
  /** 交点 Y(m) */
  y: number;
  /** 圆曲线半径(m); 0 表示该交点不设曲线(折角点) */
  radius: number;
  /** 缓和曲线长(m); <=0 表示由系统按设计速度自动计算 */
  spiralLength: number;
}

/** 平曲线单个曲线要素(交点解算结果) */
export interface HorizontalCurveElement {
  piIndex: number;
  piName: string;
  radius: number;
  spiralIn: number;
  spiralOut: number;
  /** 偏角(弧度, 带符号: 左偏正/右偏负, 按本系统坐标约定) */
  deflection: number;
  /** 圆曲线段转角(弧度) */
  centralAngle: number;
  tangent: number;
  curveLength: number;
  /** ZH/HY/QZ/YH/HZ 五点桩号 */
  zhStation: number;
  hyStation: number;
  qzStation: number;
  yhStation: number;
  hzStation: number;
}

/** 平面线形解算结果 */
export interface HorizontalAlignment {
  pis: HorizontalPI[];
  /** 起点桩号(m), 默认 0 */
  startStation: number;
  totalLength: number;
  elements: HorizontalCurveElement[];
}

/** 纵断面变坡点(PVI)输入 */
export interface VerticalPVI {
  id: string;
  name: string;
  /** 桩号(m) */
  station: number;
  /** 设计高程(m) */
  elevation: number;
  /** 竖曲线半径(m); 0 表示不设竖曲线 */
  radius: number;
}

/** 竖曲线要素 */
export interface VerticalCurveElement {
  pviIndex: number;
  radius: number;
  /** 坡度 i1(小数, 升坡正) */
  gradeIn: number;
  gradeOut: number;
  /** 坡度代数差 ω = i2 - i1 */
  omega: number;
  length: number;
  tangent: number;
  /** 凸形(true) / 凹形(false) */
  isCrest: boolean;
  startStation: number;
  endStation: number;
  /** 变坡点高程 */
  pviElevation: number;
}

export interface VerticalAlignment {
  pvis: VerticalPVI[];
  elements: VerticalCurveElement[];
  totalLength: number;
}

/** 横断面上的一个轮廓点(相对路中线): offset 左负右正(m), dz 相对设计标高(m) */
export interface CrossSectionPoint {
  offset: number;
  dz: number;
  /** 该点附带的地物类型, 用于判定遮挡来源与三维渲染 */
  kind: 'road' | 'shoulder' | 'barrier' | 'slope' | 'fill-slope' | 'green' | 'ditch' | 'terrain';
}

/** 横断面模板: 按桩号区间生效 */
export interface CrossSectionTemplate {
  id: string;
  name: string;
  /** 起始/结束桩号(m) */
  startStation: number;
  endStation: number;
  /** 左侧轮廓点(中线向外侧, offset<=0), 不含 (0,0) */
  left: CrossSectionPoint[];
  /** 右侧轮廓点(offset>=0) */
  right: CrossSectionPoint[];
  /** 路拱/超高横坡(小数, 左幅): 正=左高右低; 用于车道面插值 */
  crossfallLeft: number;
  crossfallRight: number;
}

/** DEM 规则格网地形 */
export interface DEMData {
  id: string;
  name: string;
  /** 格网原点(测量坐标) */
  originX: number;
  originY: number;
  /** 格网间距(m) */
  cellSize: number;
  cols: number;
  rows: number;
  /** 行优先高程(m), 长度 cols*rows */
  heights: Float64Array | number[];
}

/** 三维路线某桩号处的局部标架 */
export interface AlignmentFrame {
  station: number;
  /** 测量坐标 x/y */
  x: number;
  y: number;
  /** 设计高程 */
  z: number;
  /** 切线方位角(弧度, 北方向为0顺时针, 与测量坐标一致) */
  azimuth: number;
  /** 纵向坡度(小数) */
  grade: number;
  /** 平面曲率(1/m, 左偏正) */
  curvature: number;
  /** 法向(横向水平, 左侧为正) */
  normalX: number;
  normalY: number;
}

/** 遮挡物类型 */
export type ObstructionKind =
  | 'cut-slope' // 挖方边坡
  | 'barrier' // 护栏/挡墙
  | 'green' // 中分带绿化
  | 'crest-curve' // 凸形竖曲线(路面自身)
  | 'terrain' // DEM 地形
  | 'fill-slope'; // 填方边坡

/** 单桩号视距校核结果 */
export interface StationCheckResult {
  station: number;
  /** 实际可用停车视距(m) */
  availableSightDistance: number;
  /** 规范要求停车视距(m) */
  requiredSightDistance: number;
  pass: boolean;
  /** 首次遮挡发生处距视点的距离(m) */
  obstructionDistance: number | null;
  obstructionKind: ObstructionKind | null;
  /** 遮挡点三维坐标(测量系) */
  obstructionPoint: { x: number; y: number; z: number } | null;
  /** 驾驶员视点坐标 */
  eyePoint: { x: number; y: number; z: number };
  /** 目标(障碍物)点坐标 —— 实际可达最远端 */
  targetPoint: { x: number; y: number; z: number } | null;
  /** 工况 */
  condition: SightCondition;
}

export type SightCondition = 'day' | 'night' | 'fog';

/** 一次完整校核运行的结果包 */
export interface CheckRun {
  id: string;
  projectId: string;
  condition: SightCondition;
  designSpeed: DesignSpeed;
  requiredSD: number;
  stationInterval: number;
  finInterval: number;
  /** 雾天能见度(m), 仅 fog 工况有效 */
  fogVisibility: number | null;
  startedAt: number;
  elapsedMs: number;
  stationCount: number;
  results: StationCheckResult[];
  /** 方案备注(如"修改K3+200左侧边坡后") */
  schemeNote: string;
}

/** 报告中引用的截图 */
export interface ScreenshotRecord {
  id: string;
  runId: string;
  station: number;
  /** dataURL(png) */
  dataUrl: string;
  caption: string;
  createdAt: number;
}
