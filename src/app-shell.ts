/** 应用外壳: 侧边导航 + 页面路由, 订阅 store 变化重渲染当前页 */
import { h } from './ui/dom';
import { store, type PageId } from './store';
import { renderProjectPage } from './ui/pages/project-page';
import { renderHorizontalPage } from './ui/pages/horizontal-page';
import { renderVerticalPage } from './ui/pages/vertical-page';
import { renderCrossSectionPage } from './ui/pages/cross-section-page';
import { renderAlignment3DPage } from './ui/pages/alignment3d-page';
import { renderSightCheckPage } from './ui/pages/sight-check-page';
import { renderReportPage } from './ui/pages/report-page';

const NAV: { id: PageId; label: string; icon: string }[] = [
  { id: 'project', label: '项目', icon: '📁' },
  { id: 'horizontal', label: '平面线形', icon: '📐' },
  { id: 'vertical', label: '纵断面', icon: '📈' },
  { id: 'cross-section', label: '横断面', icon: '⊟' },
  { id: 'alignment3d', label: '三维路线', icon: '🧭' },
  { id: 'sight-check', label: '视距校核/漫游', icon: '👁' },
  { id: 'report', label: '报告', icon: '📋' },
];

const renderers: Record<PageId, (root: HTMLElement) => void> = {
  project: renderProjectPage,
  horizontal: renderHorizontalPage,
  vertical: renderVerticalPage,
  'cross-section': renderCrossSectionPage,
  alignment3d: renderAlignment3DPage,
  'sight-check': renderSightCheckPage,
  report: renderReportPage,
};

export function mountApp(root: HTMLElement): void {
  const sidebar = h('aside', { className: 'sidebar' });
  const brand = h('div', { className: 'brand' }, [
    h('div', ['公路弯道']),
    h('div', ['视距校核系统']),
  ]);
  const nav = h('nav', {});
  sidebar.append(brand, nav, h('div', { className: 'footer' }, ['TypeScript + Babylon.js\nWeb Worker + IndexedDB']));

  const workspace = h('main', { className: 'workspace' });
  root.append(sidebar, workspace);

  function renderNav(): void {
    nav.replaceChildren();
    const current = store.getState().page;
    for (const item of NAV) {
      const btn = h('button', {
        className: item.id === current ? 'active' : '',
        onClick: () => {
          store.set({ page: item.id });
        },
      }, [h('span', { className: 'nav-icon' }, [item.icon]), item.label]);
      nav.append(btn);
    }
  }

  function renderPage(): void {
    const page = store.getState().page;
    // 释放旧页 WebGL 资源: 简单清空即可, 各页 MutationObserver 会 dispose
    workspace.replaceChildren();
    try {
      renderers[page](workspace);
    } catch (err) {
      workspace.append(h('div', { className: 'alert alert-error', style: 'margin:20px' }, [
        `页面渲染错误: ${err instanceof Error ? err.message : String(err)}`,
      ]));
    }
  }

  store.subscribe(() => {
    renderNav();
  });
  // 页面切换需要重渲染; 通过订阅 page 变化
  let lastPage = store.getState().page;
  store.subscribe((state) => {
    if (state.page !== lastPage) {
      lastPage = state.page;
      renderPage();
    }
  });

  renderNav();
  renderPage();
}
