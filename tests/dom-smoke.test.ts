// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';

// jsdom 无 IndexedDB: mock 存储层为内存实现
const mem = new Map<string, unknown[]>();
vi.mock('../src/storage', () => ({
  storage: {
    putProject: vi.fn(async (p: unknown) => {
      mem.set('projects', [...(mem.get('projects') ?? []).filter((x) => (x as { id: string }).id !== (p as { id: string }).id), p]);
    }),
    getProject: vi.fn(async () => undefined),
    listProjects: vi.fn(async () => (mem.get('projects') ?? []) as never),
    deleteProject: vi.fn(async () => {}),
    saveHorizontal: vi.fn(async () => {}),
    saveVertical: vi.fn(async () => {}),
    saveCrossSections: vi.fn(async () => {}),
    saveDEM: vi.fn(async () => {}),
    getHorizontal: vi.fn(async () => []),
    getVertical: vi.fn(async () => []),
    getCrossSections: vi.fn(async () => []),
    getDEM: vi.fn(async () => null),
    saveRun: vi.fn(async () => {}),
    listRuns: vi.fn(async () => []),
    saveScreenshot: vi.fn(async () => {}),
    listScreenshots: vi.fn(async () => []),
  },
  STORES: {},
}));

import { mountApp } from '../src/app-shell';
import { store } from '../src/store';
import { generateSampleRoute } from '../src/core/sample-data';

describe('应用 DOM 冒烟测试 (jsdom)', () => {
  beforeEach(() => {
    mem.clear();
    document.body.replaceChildren();
    store.set({ page: 'project' });
  });

  it('应用外壳挂载: 侧边导航含全部 7 个入口', () => {
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root);
    const buttons = root.querySelectorAll('.sidebar nav button');
    expect(buttons.length).toBe(7);
    const labels = [...buttons].map((b) => b.textContent ?? '');
    for (const name of ['项目', '平面线形', '纵断面', '横断面', '三维路线', '视距校核', '报告']) {
      expect(labels.some((l) => l.includes(name))).toBe(true);
    }
  });

  it('项目页渲染新建表单与规范提示', () => {
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root);
    expect(root.textContent).toContain('项目管理');
    expect(root.textContent).toContain('停车视距');
    // 速度下拉
    expect(root.querySelector('select')).toBeTruthy();
  });

  it('载入示例工程后, 平面/纵断/横断面页面均可渲染且数据齐全', () => {
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root);
    const sample = generateSampleRoute();
    store.set({
      project: {
        id: 'p1', name: '示例', description: '', designSpeed: 80,
        stationInterval: 20, finInterval: 2, createdAt: 0, updatedAt: 0,
      },
      horizontalPIs: sample.horizontalPIs,
      verticalPVIs: sample.verticalPVIs,
      crossSections: sample.crossSections,
      dem: sample.dem,
    });

    // 平面页: 应解算出平曲线要素
    store.set({ page: 'horizontal' });
    expect(root.textContent).toContain('平面线形');
    expect(root.textContent).toContain('解算结果');
    expect(root.textContent).toContain('JD1');

    // 纵断页: 凸/凹竖曲线
    store.set({ page: 'vertical' });
    expect(root.textContent).toContain('纵断面');
    expect(root.textContent).toContain('竖曲线要素');
    expect(root.textContent).toContain('凹形');
    expect(root.textContent).toContain('凸形');

    // 横断面页: 模板列表与 SVG 预览
    store.set({ page: 'cross-section' });
    expect(root.textContent).toContain('横断面设计');
    expect(root.querySelector('svg')).toBeTruthy();
    expect(root.textContent).toContain('护栏');

    // 报告页(无校核记录时优雅提示)
    store.set({ page: 'report' });
    expect(root.textContent).toContain('视距校核报告');
  });

  it('导航点击切换页面', () => {
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root);
    const navButtons = [...root.querySelectorAll('.sidebar nav button')] as HTMLButtonElement[];
    const verticalBtn = navButtons.find((b) => b.textContent?.includes('纵断'))!;
    verticalBtn.click();
    expect(store.getState().page).toBe('vertical');
    expect(root.textContent).toContain('纵断面');
  });
});
