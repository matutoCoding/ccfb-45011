/**
 * 轻量全局状态管理(无框架依赖): 可观察 store + 选择订阅。
 * 集中持有当前项目、线形数据、最新校核结果与运行状态。
 */
import type {
  CheckRun,
  CrossSectionTemplate,
  DEMData,
  HorizontalPI,
  Project,
  SightCondition,
  VerticalPVI,
} from './types';

export type PageId =
  | 'project'
  | 'horizontal'
  | 'vertical'
  | 'cross-section'
  | 'alignment3d'
  | 'sight-check'
  | 'report';

export interface AppState {
  page: PageId;
  project: Project | null;
  horizontalPIs: HorizontalPI[];
  verticalPVIs: VerticalPVI[];
  crossSections: CrossSectionTemplate[];
  dem: DEMData | null;
  latestRun: CheckRun | null;
  runs: CheckRun[];
  checking: boolean;
  checkProgress: number;
  condition: SightCondition;
  fogVisibility: number;
  /** 当前驾驶视角漫游的桩号 */
  driveStation: number;
}

type Listener = (state: AppState) => void;

const initialState: AppState = {
  page: 'project',
  project: null,
  horizontalPIs: [],
  verticalPVIs: [],
  crossSections: [],
  dem: null,
  latestRun: null,
  runs: [],
  checking: false,
  checkProgress: 0,
  condition: 'day',
  fogVisibility: 100,
  driveStation: 0,
};

class Store {
  private state: AppState = { ...initialState };
  private listeners = new Set<Listener>();

  getState(): AppState {
    return this.state;
  }

  /** 局部更新并通知 */
  set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.state);
  }
}

export const store = new Store();
