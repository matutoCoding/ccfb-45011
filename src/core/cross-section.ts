/**
 * 横断面: 按桩号区间匹配模板, 输出轮廓折线(路幅/超高/边坡/护栏/中分带绿化)
 */
import type { AlignmentFrame, CrossSectionPoint, CrossSectionTemplate } from '../types';
import type { Alignment3D } from './alignment3d';

export class CrossSectionModel {
  constructor(readonly templates: CrossSectionTemplate[]) {
    const sorted = [...templates].sort((a, b) => a.startStation - b.startStation);
    this.templates = sorted;
  }

  /** 找桩号生效模板(找不到取最近的首/末模板) */
  templateAt(station: number): CrossSectionTemplate {
    const t = this.templates;
    if (t.length === 0) throw new Error('没有横断面模板');
    for (const tp of t) {
      if (station >= tp.startStation && station <= tp.endStation) return tp;
    }
    return station < t[0].startStation ? t[0] : t[t.length - 1];
  }

  /** 桩号处完整轮廓(左外->右外, 按横偏严格升序, 含中线点) */
  sectionAt(station: number): CrossSectionPoint[] {
    const tp = this.templateAt(station);
    const pts: CrossSectionPoint[] = [];
    pts.push(...tp.left.map((p) => ({ ...p })));
    pts.push({ offset: 0, dz: 0, kind: 'road' as const });
    pts.push(...tp.right.map((p) => ({ ...p })));
    // 关键: 整体按横偏升序, 保证轮廓折线连续、插值有效
    pts.sort((a, b) => a.offset - b.offset);
    return pts;
  }

  /** 轮廓点在指定标架下的世界坐标折线 */
  profileWorldAt(align: Alignment3D, frame: AlignmentFrame): { x: number; y: number; z: number; kind: CrossSectionPoint['kind'] }[] {
    const section = this.sectionAt(frame.station);
    return section.map((p) => {
      const w = align.worldPoint(frame, p.offset, p.dz);
      return { ...w, kind: p.kind };
    });
  }

  /** 任意横偏处相对设计标高的高差(轮廓折线线性插值, 轮廓外按最外坡率外延) */
  dzAtOffset(station: number, offset: number): number {
    const sec = this.sectionAt(station);
    if (offset <= sec[0].offset) {
      const a = sec[0];
      const b = sec[1] ?? a;
      const slope = b.offset === a.offset ? 0 : (b.dz - a.dz) / (b.offset - a.offset);
      return a.dz + slope * (offset - a.offset);
    }
    for (let i = 0; i < sec.length - 1; i++) {
      const a = sec[i];
      const b = sec[i + 1];
      if (offset >= a.offset && offset <= b.offset) {
        const t = b.offset === a.offset ? 0 : (offset - a.offset) / (b.offset - a.offset);
        return a.dz + (b.dz - a.dz) * t;
      }
    }
    const last = sec[sec.length - 1];
    const prev = sec[sec.length - 2] ?? last;
    const slope = last.offset === prev.offset ? 0 : (last.dz - prev.dz) / (last.offset - prev.offset);
    return last.dz + slope * (offset - last.offset);
  }
}

/** 标准山区高速半幅横断面模板构造器(供示例数据/快速建模) */
export function buildStandardTemplate(args: {
  id: string;
  name: string;
  startStation: number;
  endStation: number;
  /** 单向车道宽(m), 山区高速常用 2×3.75 */
  laneWidth: number;
  laneCount: number;
  shoulderWidth: number;
  /** 护栏高(m) */
  barrierHeight: number;
  /** 中分带宽度(m) */
  medianWidth: number;
  medianGreenHeight: number;
  /** 挖方: 边坡级数与坡高/坡率(1:n) */
  cutSlopeHeight: number;
  cutSlopeRatio: number;
  /** 超高横坡(小数) */
  superelevation: number;
  /** true=挖方(生成挖方边坡), false=填方 */
  isCut: boolean;
}): CrossSectionTemplate {
  const {
    id, name, startStation, endStation, laneWidth, laneCount, shoulderWidth,
    barrierHeight, medianWidth, medianGreenHeight, cutSlopeHeight, cutSlopeRatio,
    superelevation, isCut,
  } = args;

  const halfCarriage = laneWidth * laneCount;
  const se = superelevation;

  const makeSide = (dir: 1 | -1): CrossSectionPoint[] => {
    const pts: CrossSectionPoint[] = [];
    const halfMed = medianWidth / 2;
    // 中分带缘石(内侧)
    pts.push({ offset: dir * halfMed, dz: 0.08, kind: 'road' });
    // 车道边(按超高横坡)
    pts.push({ offset: dir * halfCarriage, dz: -dir * se * (halfCarriage - halfMed), kind: 'road' });
    // 硬路肩
    pts.push({ offset: dir * (halfCarriage + shoulderWidth), dz: -dir * se * (halfCarriage + shoulderWidth - halfMed) - 0.02, kind: 'shoulder' });
    // 护栏(波形梁, 立柱+梁顶两点)
    const barrierOffset = dir * (halfCarriage + shoulderWidth + 0.25);
    const barrierBaseDz = -dir * se * (halfCarriage + shoulderWidth - halfMed) - 0.02;
    pts.push({ offset: barrierOffset, dz: barrierBaseDz + barrierHeight, kind: 'barrier' });
    if (isCut) {
      // 挖方边坡: 一级坡 + 平台 + 二级坡
      const toe = Math.abs(barrierOffset) + 0.5;
      pts.push({ offset: dir * toe, dz: barrierBaseDz, kind: 'ditch' });
      pts.push({ offset: dir * (toe + cutSlopeRatio * cutSlopeHeight), dz: barrierBaseDz + cutSlopeHeight, kind: 'slope' });
      pts.push({ offset: dir * (toe + cutSlopeRatio * cutSlopeHeight + 2), dz: barrierBaseDz + cutSlopeHeight + 0.1, kind: 'slope' });
      pts.push({
        offset: dir * (toe + cutSlopeRatio * cutSlopeHeight + 2 + cutSlopeRatio * cutSlopeHeight),
        dz: barrierBaseDz + 2 * cutSlopeHeight + 0.1,
        kind: 'terrain',
      });
    } else {
      // 填方边坡(向外下斜)
      const toe = Math.abs(barrierOffset) + 0.5;
      pts.push({ offset: dir * toe, dz: barrierBaseDz, kind: 'shoulder' });
      pts.push({ offset: dir * (toe + cutSlopeRatio * cutSlopeHeight), dz: barrierBaseDz - cutSlopeHeight, kind: 'fill-slope' as CrossSectionPoint['kind'] });
    }
    return pts;
  };

  const left = makeSide(-1).sort((a, b) => b.offset - a.offset);
  const right = makeSide(1).sort((a, b) => a.offset - b.offset);
  // 中分带绿化(只在一侧中点附近加一个绿岛点, 左右模板对称即可)
  left.push({ offset: -0.5, dz: medianGreenHeight, kind: 'green' });
  right.unshift({ offset: 0.5, dz: medianGreenHeight, kind: 'green' });

  return {
    id,
    name,
    startStation,
    endStation,
    left: left.sort((a, b) => b.offset - a.offset),
    right: right.sort((a, b) => a.offset - b.offset),
    crossfallLeft: se,
    crossfallRight: se,
  };
}
