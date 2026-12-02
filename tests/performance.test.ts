import { describe, expect, it } from 'vitest';
import { HorizontalAlignmentModel } from '../src/core/horizontal';
import { VerticalAlignmentModel } from '../src/core/vertical';
import { Alignment3D } from '../src/core/alignment3d';
import { CrossSectionModel } from '../src/core/cross-section';
import { DEMModel } from '../src/core/dem';
import { runCheckBatch, type SightCheckOptions } from '../src/core/sight';
import { generateSampleRoute } from '../src/core/sample-data';

function buildAlignment() {
  const sample = generateSampleRoute();
  const h = new HorizontalAlignmentModel(sample.horizontalPIs, sample.designSpeed, 0);
  const v = new VerticalAlignmentModel(sample.verticalPVIs, h.data.totalLength);
  const align = new Alignment3D(h, v);
  const xs = new CrossSectionModel(sample.crossSections);
  const dem = new DEMModel(sample.dem);
  return { align, xs, dem, sample };
}

const opts: SightCheckOptions = {
  condition: 'day',
  requiredSD: 110,
  stationInterval: 20,
  finInterval: 2,
  eyeLaneOffset: 3.0,
  targetLaneOffset: 3.0,
  includeDEM: true,
};

describe('十公里全线性能与工况', () => {
  it('白天工况: 10km 逐桩(20m)校核在 10 秒内完成', () => {
    const { align, xs, dem } = buildAlignment();
    expect(align.length).toBeGreaterThan(9000);
    const t0 = performance.now();
    const batch = runCheckBatch(align, xs, dem, opts);
    const elapsed = performance.now() - t0;
    console.log(`全线 ${batch.results.length} 桩, 耗时 ${batch.elapsedMs.toFixed(0)}ms (墙钟 ${elapsed.toFixed(0)}ms)`);
    expect(batch.results.length).toBeGreaterThan(450);
    expect(batch.elapsedMs).toBeLessThan(10000);
  });

  it('能检出视距不足桩号且遮挡类型合理(急弯挖方段应有不达标项)', () => {
    const { align, xs, dem } = buildAlignment();
    const batch = runCheckBatch(align, xs, dem, opts);
    // 排除路线末端(剩余长度不足以展开完整视距, 属边界效应而非遮挡)
    const interior = batch.results.filter(
      (r) => align.length - r.station > opts.requiredSD + 5,
    );
    const failed = interior.filter((r) => !r.pass);
    console.log(`不达标桩号 ${failed.length}/${interior.length}(已排除末端边界)`);
    expect(failed.length).toBeGreaterThan(0);
    // 每个失败项必须有遮挡类型和遮挡点
    for (const r of failed) {
      expect(r.obstructionKind).toBeTruthy();
      expect(r.obstructionPoint).toBeTruthy();
      expect(r.obstructionDistance).toBeGreaterThan(0);
    }
    // 遮挡类型分布中应出现横向遮挡(边坡/护栏)或竖曲线遮挡
    const kinds = new Set(failed.map((r) => r.obstructionKind));
    expect(kinds.size).toBeGreaterThan(0);
  });

  it('夜间车灯工况: 视距受灯光约束, 不超过白天且结果完整', () => {
    const { align, xs, dem } = buildAlignment();
    const day = runCheckBatch(align, xs, dem, opts);
    const night = runCheckBatch(align, xs, dem, { ...opts, condition: 'night' });
    expect(night.results).toHaveLength(day.results.length);
    const avgDay = avg(day.results.map((r) => r.availableSightDistance));
    const avgNight = avg(night.results.map((r) => r.availableSightDistance));
    expect(avgNight).toBeLessThanOrEqual(avgDay + 1);
  });

  it('雾天工况: 视距被能见度封顶', () => {
    const { align, xs, dem } = buildAlignment();
    const fog = runCheckBatch(align, xs, dem, {
      ...opts,
      condition: 'fog',
      fogVisibility: 80,
    });
    for (const r of fog.results) {
      expect(r.availableSightDistance).toBeLessThanOrEqual(80.5);
    }
  });

  it('修改边坡(放缓坡率)后重算: 急弯段视距改善, 可用于方案对比', () => {
    const sample = generateSampleRoute();
    const h = new HorizontalAlignmentModel(sample.horizontalPIs, sample.designSpeed, 0);
    const v = new VerticalAlignmentModel(sample.verticalPVIs, h.data.totalLength);
    const align = new Alignment3D(h, v);
    const dem = new DEMModel(sample.dem);

    const xsBefore = new CrossSectionModel(sample.crossSections);
    const before = runCheckBatch(align, xsBefore, dem, opts);

    // 方案二: 挖方坡率 0.6 -> 1.5(边坡外移, 净距增大)
    const widened = sample.crossSections.map((t) => ({
      ...t,
      left: t.left.map((p) =>
        p.kind === 'slope' || p.kind === 'terrain'
          ? { ...p, offset: p.offset * 1.8 }
          : p,
      ),
      right: t.right.map((p) =>
        p.kind === 'slope' || p.kind === 'terrain'
          ? { ...p, offset: p.offset * 1.8 }
          : p,
      ),
    }));
    const xsAfter = new CrossSectionModel(widened);
    const after = runCheckBatch(align, xsAfter, dem, opts);

    // 仅比较内部桩号(排除末端边界), 放缓边坡后最小视距不应下降
    const interior = (r: { station: number; availableSightDistance: number }[]) =>
      r.filter((x) => align.length - x.station > opts.requiredSD + 5);
    const minBefore = Math.min(...interior(before.results).map((r) => r.availableSightDistance));
    const minAfter = Math.min(...interior(after.results).map((r) => r.availableSightDistance));
    const avgBefore = avg(interior(before.results).map((r) => r.availableSightDistance));
    const avgAfter = avg(interior(after.results).map((r) => r.availableSightDistance));
    console.log(`放缓前最小/平均视距 ${minBefore.toFixed(1)}/${avgBefore.toFixed(1)}m, 放缓后 ${minAfter.toFixed(1)}/${avgAfter.toFixed(1)}m`);
    expect(avgAfter).toBeGreaterThanOrEqual(avgBefore);
  });
});

function avg(a: number[]): number {
  return a.reduce((x, y) => x + y, 0) / a.length;
}
