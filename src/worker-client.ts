/**
 * 视距 Worker 客户端: Promise 化封装, 支持进度回调与超时。
 * Vite 下用 `new Worker(new URL(...), { type: 'module' })` 打包独立 chunk。
 */
import type { CheckRun } from './types';
import type { CheckRequestPayload, WorkerRequest, WorkerResponse } from './worker-protocol';

export class SightWorkerClient {
  private worker: Worker | null = null;
  private nextReqId = 1;
  private pending = new Map<
    number,
    {
      resolve: (run: CheckRun) => void;
      reject: (err: Error) => void;
      onProgress?: (pct: number) => void;
    }
  >();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('./sight.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      const entry = this.pending.get(msg.reqId);
      if (!entry) return;
      if (msg.type === 'progress') {
        entry.onProgress?.(msg.pct);
      } else if (msg.type === 'check-done') {
        this.pending.delete(msg.reqId);
        entry.resolve(msg.run);
      } else if (msg.type === 'error') {
        this.pending.delete(msg.reqId);
        entry.reject(new Error(msg.message));
      }
    };
    this.worker.onerror = (ev) => {
      for (const [id, entry] of this.pending) {
        entry.reject(new Error(ev.message || 'Worker 运行错误'));
        this.pending.delete(id);
      }
    };
    return this.worker;
  }

  runCheck(
    payload: CheckRequestPayload,
    onProgress?: (pct: number) => void,
  ): Promise<CheckRun> {
    const worker = this.ensure();
    const reqId = this.nextReqId++;
    return new Promise<CheckRun>((resolve, reject) => {
      this.pending.set(reqId, { resolve, reject, onProgress });
      worker.postMessage({ type: 'run-check', payload, reqId } satisfies WorkerRequest);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
