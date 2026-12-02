/**
 * 视距计算 Web Worker: 重计算不阻塞 UI。
 * 主线程传入纯数据, Worker 内重建几何模型并运行鳍面法校核。
 */
import { HorizontalAlignmentModel } from './core/horizontal';
import { VerticalAlignmentModel } from './core/vertical';
import { Alignment3D } from './core/alignment3d';
import { CrossSectionModel } from './core/cross-section';
import { DEMModel } from './core/dem';
import { assembleCheckRun, runCheckBatch } from './core/sight';
import type { WorkerRequest, WorkerResponse } from './worker-protocol';

function post(msg: WorkerResponse): void {
  (self as unknown as Worker).postMessage(msg);
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  if (req.type === 'ping') {
    post({ type: 'pong', reqId: req.reqId });
    return;
  }
  if (req.type !== 'run-check') return;
  const p = req.payload;
  try {
    const h = new HorizontalAlignmentModel(p.horizontalPIs, p.designSpeed, 0);
    const v = new VerticalAlignmentModel(p.verticalPVIs, h.data.totalLength);
    const align = new Alignment3D(h, v);
    const xs = new CrossSectionModel(p.crossSections);
    const dem = p.dem ? new DEMModel(p.dem) : null;

    const batch = runCheckBatch(
      align,
      xs,
      dem,
      {
        condition: p.condition,
        requiredSD: p.requiredSD,
        stationInterval: p.stationInterval,
        finInterval: p.finInterval,
        eyeLaneOffset: p.eyeLaneOffset,
        targetLaneOffset: p.targetLaneOffset,
        fogVisibility: p.fogVisibility ?? undefined,
        includeDEM: !!dem,
      },
      (pct) => post({ type: 'progress', reqId: req.reqId, pct }),
    );

    const run = assembleCheckRun(
      p.projectId,
      {
        condition: p.condition,
        requiredSD: p.requiredSD,
        stationInterval: p.stationInterval,
        finInterval: p.finInterval,
        eyeLaneOffset: p.eyeLaneOffset,
        targetLaneOffset: p.targetLaneOffset,
        fogVisibility: p.fogVisibility ?? undefined,
      },
      batch,
      p.schemeNote,
      p.designSpeed,
    );
    post({ type: 'check-done', reqId: req.reqId, run });
  } catch (err) {
    post({
      type: 'error',
      reqId: req.reqId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
