/**
 * 应用共享上下文: 从 store 数据构建几何模型、统一持久化、Worker 校核触发。
 */
import { store } from '../store';
import { storage } from '../storage';
import { HorizontalAlignmentModel } from '../core/horizontal';
import { VerticalAlignmentModel } from '../core/vertical';
import { Alignment3D } from '../core/alignment3d';
import { CrossSectionModel } from '../core/cross-section';
import { DEMModel } from '../core/dem';
import { SightWorkerClient } from '../worker-client';
import { NORM_STOPPING_SIGHT_DISTANCE } from '../types';
import type { AlignmentFrame } from '../types';

export const workerClient = new SightWorkerClient();

/** 由当前状态构建平面模型(数据不足时抛错) */
export function buildHorizontal(): HorizontalAlignmentModel {
  const s = store.getState();
  if (!s.project) throw new Error('请先创建项目');
  if (s.horizontalPIs.length < 2) throw new Error('平面交点不足 2 个');
  return new HorizontalAlignmentModel(s.horizontalPIs, s.project.designSpeed, 0);
}

/** 构建完整三维路线组合模型 */
export function buildAlignment3D(): {
  align: Alignment3D;
  xs: CrossSectionModel;
  dem: DEMModel | null;
} {
  const s = store.getState();
  const h = buildHorizontal();
  if (s.verticalPVIs.length < 2) throw new Error('纵断面变坡点不足 2 个');
  const v = new VerticalAlignmentModel(s.verticalPVIs, h.data.totalLength);
  const align = new Alignment3D(h, v);
  if (s.crossSections.length === 0) throw new Error('缺少横断面模板');
  const xs = new CrossSectionModel(s.crossSections);
  const dem = s.dem ? new DEMModel(s.dem) : null;
  return { align, xs, dem };
}

/** 保存当前全部线形数据到 IndexedDB */
export async function persistAll(): Promise<void> {
  const s = store.getState();
  if (!s.project) return;
  await storage.saveHorizontal(s.project.id, s.horizontalPIs);
  await storage.saveVertical(s.project.id, s.verticalPVIs);
  await storage.saveCrossSections(s.project.id, s.crossSections);
  if (s.dem) await storage.saveDEM(s.project.id, s.dem);
}

/** 从 IndexedDB 载入项目的全部数据 */
export async function loadProjectData(projectId: string): Promise<void> {
  const [project, horizontalPIs, verticalPVIs, crossSections, dem, runs] = await Promise.all([
    storage.getProject(projectId),
    storage.getHorizontal(projectId),
    storage.getVertical(projectId),
    storage.getCrossSections(projectId),
    storage.getDEM(projectId),
    storage.listRuns(projectId),
  ]);
  if (!project) throw new Error('项目不存在');
  store.set({
    project,
    horizontalPIs,
    verticalPVIs,
    crossSections,
    dem,
    runs,
    latestRun: runs[0] ?? null,
    driveStation: 0,
  });
}

export function requiredSD(): number {
  const p = store.getState().project;
  return p ? NORM_STOPPING_SIGHT_DISTANCE[p.designSpeed] : 110;
}

export function frameAt(station: number): AlignmentFrame | null {
  try {
    const { align } = buildAlignment3D();
    return align.frameAt(station);
  } catch {
    return null;
  }
}
