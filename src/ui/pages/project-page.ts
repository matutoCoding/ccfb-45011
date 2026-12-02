/** 项目页: 项目管理、设计参数、示例数据一键载入 */
import { h, clear, badge } from '../dom';
import { store } from '../../store';
import { storage } from '../../storage';
import { persistAll, loadProjectData } from '../app-context';
import { generateSampleRoute } from '../../core/sample-data';
import {
  NORM_STOPPING_SIGHT_DISTANCE,
  type DesignSpeed,
  type Project,
} from '../../types';
import { uid } from '../../core/math-utils';

export function renderProjectPage(root: HTMLElement): void {
  clear(root);
  const s = store.getState();

  root.append(
    h('h1', { className: 'page-title' }, ['项目管理']),
    h('p', { className: 'page-sub' }, ['创建公路项目、设置设计速度与逐桩/鳍面计算精度, 所有数据保存在浏览器 IndexedDB。']),
  );

  // 新建项目表单
  const card = h('div', { className: 'card' });
  const nameInput = h('input', { value: s.project?.name ?? '山区高速改扩建工程' }) as HTMLInputElement;
  const descInput = h('input', { value: s.project?.description ?? '十公里山区高速视距校核' }) as HTMLInputElement;
  const speedSelect = h('select', {}, (
    [20, 30, 40, 60, 80, 100, 120] as DesignSpeed[]
  ).map((v) => h('option', { value: v, selected: (s.project?.designSpeed ?? 80) === v }, [`${v} km/h`]))) as HTMLSelectElement;
  const stationInterval = h('input', { type: 'number', value: s.project?.stationInterval ?? 20, min: 5 }) as HTMLInputElement;
  const finInterval = h('input', { type: 'number', value: s.project?.finInterval ?? 2, min: 0.5, step: 0.5 }) as HTMLInputElement;

  card.append(
    h('h3', {}, [s.project ? '当前项目参数(修改后保存)' : '新建项目']),
    h('div', { className: 'form-grid' }, [
      h('div', { className: 'field' }, [h('label', {}, ['项目名称']), nameInput]),
      h('div', { className: 'field' }, [h('label', {}, ['描述']), descInput]),
      h('div', { className: 'field' }, [h('label', {}, ['设计速度']), speedSelect]),
      h('div', { className: 'field' }, [h('label', {}, ['逐桩间距 (m)']), stationInterval]),
      h('div', { className: 'field' }, [h('label', {}, ['鳍面间距 (m), 精度核心']), finInterval]),
    ]),
    h('div', { className: 'btn-row' }, [
      h('button', {
        className: 'btn',
        onClick: () => void saveProject(),
      }, [s.project ? '保存修改' : '创建项目']),
      h('button', {
        className: 'btn secondary',
        onClick: () => void loadSample(),
      }, ['载入 10km 山区示例工程']),
    ]),
  );
  root.append(card);

  // 规范提示
  const speed = parseInt(speedSelect.value, 10) as DesignSpeed;
  root.append(h('div', { className: 'alert alert-info' }, [
    `设计速度 ${speed} km/h 对应规范停车视距 ${NORM_STOPPING_SIGHT_DISTANCE[speed]} m; ` +
    '驾驶员视点高 1.2m、障碍物高 0.1m (JTG D20-2017)。',
  ]));

  // 已有项目列表
  const listCard = h('div', { className: 'card' });
  listCard.append(h('h3', {}, ['已保存项目']));
  const listWrap = h('div', {});
  listCard.append(listWrap);
  root.append(listCard);
  void refreshList();

  async function saveProject(): Promise<void> {
    const existing = store.getState().project;
    const now = Date.now();
    const project: Project = {
      id: existing?.id ?? uid('prj'),
      name: nameInput.value || '未命名项目',
      description: descInput.value,
      designSpeed: speed,
      stationInterval: parseFloat(stationInterval.value) || 20,
      finInterval: parseFloat(finInterval.value) || 2,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await storage.putProject(project);
    store.set({ project });
    await persistAll();
    await refreshList();
  }

  async function loadSample(): Promise<void> {
    const now = Date.now();
    const project: Project = {
      id: uid('prj'),
      name: '示例·十公里山区高速',
      description: '程序生成: 多个急弯 + 凹/凸竖曲线 + 挖填方横断面 + DEM',
      designSpeed: 80,
      stationInterval: 20,
      finInterval: 2,
      createdAt: now,
      updatedAt: now,
    };
    const sample = generateSampleRoute();
    await storage.putProject(project);
    store.set({
      project,
      horizontalPIs: sample.horizontalPIs,
      verticalPVIs: sample.verticalPVIs,
      crossSections: sample.crossSections,
      dem: sample.dem,
      runs: [],
      latestRun: null,
    });
    await persistAll();
    await refreshList();
    store.set({ page: 'horizontal' });
  }

  async function refreshList(): Promise<void> {
    const projects = await storage.listProjects();
    clear(listWrap);
    if (projects.length === 0) {
      listWrap.append(h('p', { className: 'muted' }, ['暂无已保存项目']));
      return;
    }
    const rows = projects.map((p) =>
      h('tr', {}, [
        h('td', {}, [p.name]),
        h('td', {}, [`${p.designSpeed} km/h`]),
        h('td', {}, [badge(p.id === s.project?.id ? '当前' : '已存', p.id === s.project?.id ? 'info' : 'ok')]),
        h('td', {}, [new Date(p.updatedAt).toLocaleString('zh-CN')]),
        h('td', {}, [
          h('button', {
            className: 'btn small',
            onClick: () => void open(p.id),
          }, ['打开']),
          ' ',
          h('button', {
            className: 'btn small danger',
            onClick: () => void remove(p.id),
          }, ['删除']),
        ]),
      ]),
    );
    listWrap.append(h('div', { className: 'table-wrap' }, [
      h('table', { className: 'data-table' }, [h('tbody', {}, rows)]),
    ]));
  }

  async function open(id: string): Promise<void> {
    await loadProjectData(id);
  }

  async function remove(id: string): Promise<void> {
    if (!confirm('确认删除该项目及其全部线形、校核数据?')) return;
    await storage.deleteProject(id);
    if (s.project?.id === id) {
      store.set({ project: null, horizontalPIs: [], verticalPVIs: [], crossSections: [], dem: null, runs: [], latestRun: null });
    }
    await refreshList();
  }
}
