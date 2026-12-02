/**
 * Web Worker 视距计算协议与消息类型(主线程与 Worker 共享)
 */
import type {
  CheckRun,
  CrossSectionTemplate,
  DEMData,
  DesignSpeed,
  HorizontalPI,
  SightCondition,
  VerticalPVI,
} from './types';

export interface CheckRequestPayload {
  horizontalPIs: HorizontalPI[];
  verticalPVIs: VerticalPVI[];
  crossSections: CrossSectionTemplate[];
  dem: DEMData | null;
  designSpeed: DesignSpeed;
  condition: SightCondition;
  requiredSD: number;
  stationInterval: number;
  finInterval: number;
  eyeLaneOffset: number;
  targetLaneOffset: number;
  fogVisibility: number | null;
  schemeNote: string;
  projectId: string;
}

export type WorkerRequest =
  | { type: 'run-check'; payload: CheckRequestPayload; reqId: number }
  | { type: 'ping'; reqId: number };

export type WorkerResponse =
  | { type: 'progress'; reqId: number; pct: number }
  | { type: 'check-done'; reqId: number; run: CheckRun }
  | { type: 'error'; reqId: number; message: string }
  | { type: 'pong'; reqId: number };
