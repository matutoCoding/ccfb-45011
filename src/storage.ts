/**
 * IndexedDB 持久化层: 项目 / 平纵横数据 / DEM / 校核结果 / 截图。
 * 单库多对象仓库, 所有写操作结构化克隆, 支持 Float64Array(DEM)。
 */
import type {
  CheckRun,
  CrossSectionTemplate,
  DEMData,
  HorizontalPI,
  Project,
  ScreenshotRecord,
  VerticalPVI,
} from './types';

const DB_NAME = 'highway-sight-distance';
const DB_VERSION = 1;

export const STORES = {
  projects: 'projects',
  horizontal: 'horizontal',
  vertical: 'vertical',
  crossSections: 'crossSections',
  dems: 'dems',
  runs: 'runs',
  screenshots: 'screenshots',
} as const;

/** 各仓库以 projectId 为索引外键(projects 以自身 id 为主键) */
const PROJECT_SCOPED: (keyof typeof STORES)[] = [
  'horizontal',
  'vertical',
  'crossSections',
  'dems',
  'runs',
  'screenshots',
];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.projects)) {
        db.createObjectStore(STORES.projects, { keyPath: 'id' });
      }
      for (const name of PROJECT_SCOPED) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: 'id' });
          store.createIndex('projectId', 'projectId', { unique: false });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(storeName, mode);
        const req = fn(t.objectStore(storeName));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const storage = {
  // ---- 项目 ----
  async putProject(project: Project): Promise<void> {
    await tx(STORES.projects, 'readwrite', (s) => s.put(project));
  },
  async getProject(id: string): Promise<Project | undefined> {
    return tx<Project | undefined>(STORES.projects, 'readonly', (s) => s.get(id));
  },
  async listProjects(): Promise<Project[]> {
    return tx<Project[]>(STORES.projects, 'readonly', (s) => s.getAll() as IDBRequest<Project[]>);
  },
  async deleteProject(id: string): Promise<void> {
    await tx(STORES.projects, 'readwrite', (s) => s.delete(id));
    // 级联删除项目相关数据
    const db = await openDB();
    await Promise.all(
      PROJECT_SCOPED.map(
        (name) =>
          new Promise<void>((resolve, reject) => {
            const t = db.transaction(name, 'readwrite');
            const idx = t.objectStore(name).index('projectId');
            const cursorReq = idx.openCursor(IDBKeyRange.only(id));
            cursorReq.onsuccess = () => {
              const cursor = cursorReq.result;
              if (cursor) {
                cursor.delete();
                cursor.continue();
              } else resolve();
            };
            cursorReq.onerror = () => reject(cursorReq.error);
          }),
      ),
    );
  },

  // ---- 通用项目作用域数据 ----
  async put<T extends { id: string; projectId?: string }>(store: keyof typeof STORES, value: T): Promise<void> {
    await tx(store, 'readwrite', (s) => s.put(value));
  },
  async listByProject<T>(store: keyof typeof STORES, projectId: string): Promise<T[]> {
    const db = await openDB();
    return new Promise<T[]>((resolve, reject) => {
      const t = db.transaction(store, 'readonly');
      const idx = t.objectStore(store).index('projectId');
      const req = idx.getAll(IDBKeyRange.only(projectId));
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () => reject(req.error);
    });
  },
  async remove(store: keyof typeof STORES, id: string): Promise<void> {
    await tx(store, 'readwrite', (s) => s.delete(id));
  },

  // ---- 语义化快捷方法 ----
  saveHorizontal(projectId: string, pis: HorizontalPI[]): Promise<void> {
    return this.put(STORES.horizontal, { id: `${projectId}-h`, projectId, pis });
  },
  async getHorizontal(projectId: string): Promise<HorizontalPI[]> {
    const rows = await this.listByProject<{ pis: HorizontalPI[] }>(STORES.horizontal, projectId);
    return rows[0]?.pis ?? [];
  },
  saveVertical(projectId: string, pvis: VerticalPVI[]): Promise<void> {
    return this.put(STORES.vertical, { id: `${projectId}-v`, projectId, pvis });
  },
  async getVertical(projectId: string): Promise<VerticalPVI[]> {
    const rows = await this.listByProject<{ pvis: VerticalPVI[] }>(STORES.vertical, projectId);
    return rows[0]?.pvis ?? [];
  },
  saveCrossSections(projectId: string, templates: CrossSectionTemplate[]): Promise<void> {
    return this.put(STORES.crossSections, { id: `${projectId}-xs`, projectId, templates });
  },
  async getCrossSections(projectId: string): Promise<CrossSectionTemplate[]> {
    const rows = await this.listByProject<{ templates: CrossSectionTemplate[] }>(STORES.crossSections, projectId);
    return rows[0]?.templates ?? [];
  },
  saveDEM(projectId: string, dem: DEMData): Promise<void> {
    return this.put(STORES.dems, { ...dem, projectId });
  },
  async getDEM(projectId: string): Promise<DEMData | null> {
    const rows = await this.listByProject<DEMData>(STORES.dems, projectId);
    return rows[0] ?? null;
  },
  saveRun(run: CheckRun): Promise<void> {
    return this.put(STORES.runs, run);
  },
  listRuns(projectId: string): Promise<CheckRun[]> {
    return this.listByProject<CheckRun>(STORES.runs, projectId);
  },
  saveScreenshot(shot: ScreenshotRecord): Promise<void> {
    return this.put(STORES.screenshots, shot);
  },
  listScreenshots(runId: string): Promise<ScreenshotRecord[]> {
    return openDB().then(
      (db) =>
        new Promise<ScreenshotRecord[]>((resolve, reject) => {
          const t = db.transaction(STORES.screenshots, 'readonly');
          const idx = t.objectStore(STORES.screenshots).index('projectId');
          // screenshots 以 runId 关联, 这里全取后过滤
          const req = idx.getAll();
          req.onsuccess = () =>
            resolve((req.result as ScreenshotRecord[]).filter((r) => r.runId === runId));
          req.onerror = () => reject(req.error);
        }),
    );
  },
};
