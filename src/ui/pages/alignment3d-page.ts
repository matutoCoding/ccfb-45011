/** 三维路线页: Babylon 渲染平纵组合路线、横断面地物与 DEM 地形, 可叠加视距校核结果 */
import { h, clear } from '../dom';
import { store } from '../../store';
import { buildAlignment3D } from '../app-context';
import { HighwayScene } from '../../babylon/highway-scene';

export function renderAlignment3DPage(root: HTMLElement): void {
  clear(root);
  const s = store.getState();
  root.append(
    h('h1', { className: 'page-title' }, ['三维路线']),
    h('p', { className: 'page-sub' }, ['平纵面自动组合生成三维路线, 叠加 DEM 地形与横断面地物; 鼠标拖拽旋转、滚轮缩放。']),
  );
  if (!s.project) {
    root.append(h('div', { className: 'alert alert-warn' }, ['请先创建或打开项目。']));
    return;
  }

  const layout = h('div', { className: 'viewer-layout' });
  const canvasWrap = h('div', { className: 'canvas-wrap' });
  const canvas = h('canvas', {}) as HTMLCanvasElement;
  canvasWrap.append(canvas);
  const panel = h('div', { className: 'control-panel' });
  layout.append(canvasWrap, panel);
  root.append(layout);

  let scene: HighwayScene | null = null;
  try {
    const { align, xs, dem } = buildAlignment3D();
    scene = new HighwayScene(canvas);
    scene.renderAlignment(align, xs, dem);
    scene.applyCondition(s.condition, s.fogVisibility);
    if (s.latestRun) scene.renderCheckResult(s.latestRun, align);

    panel.append(
      h('h4', {}, ['场景控制']),
      h('div', { className: 'alert alert-info' }, [
        `路线总长 ${align.length.toFixed(1)} m, DEM ${dem ? `${dem.data.cols}×${dem.data.rows} 格网` : '未导入'}`,
      ]),
    );

    // 显示开关
    const toggleObstruction = h('button', { className: 'btn secondary' }, [
      s.latestRun ? '隐藏视距标注' : '暂无校核结果',
    ]) as HTMLButtonElement;
    let showOb = !!s.latestRun;
    toggleObstruction.disabled = !s.latestRun;
    toggleObstruction.addEventListener('click', () => {
      if (!scene) return;
      showOb = !showOb;
      if (showOb && s.latestRun) scene.renderCheckResult(s.latestRun, align);
      else scene.clearObstructionLayer();
      toggleObstruction.textContent = showOb ? '隐藏视距标注' : '显示视距标注';
    });
    panel.append(toggleObstruction);

    // 定位到指定桩号
    const stInput = h('input', { type: 'number', value: 0, min: 0, max: align.length }) as HTMLInputElement;
    panel.append(
      h('div', { className: 'field', style: 'margin-top:14px' }, [
        h('label', ['定位桩号 (m)']),
        h('div', { className: 'range-row' }, [
          stInput,
          h('button', {
            className: 'btn small',
            onClick: () => scene?.focusStation(parseFloat(stInput.value) || 0, align),
          }, ['定位']),
        ]),
      ]),
    );

    // 图例
    panel.append(h('h4', { style: 'margin-top:18px' }, ['图例']));
    const legend = h('div', { className: 'legend' }, [
      legendItem('#ffd233', '路线中线'),
      legendItem('#52545c', '路面'),
      legendItem('#d93333', '护栏'),
      legendItem('#8c6a3f', '边坡'),
      legendItem('#33a640', '绿化'),
      legendItem('#ff1a1a', '视距不足桩号'),
    ]);
    panel.append(legend);
  } catch (err) {
    canvasWrap.append(h('div', { className: 'alert alert-error', style: 'margin:20px' }, [
      `三维建模失败: ${err instanceof Error ? err.message : String(err)}`,
    ]));
  }

  // 卸载时释放 WebGL 资源
  const observer = new MutationObserver(() => {
    if (!document.body.contains(canvas)) {
      scene?.dispose();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function legendItem(color: string, text: string): HTMLElement {
  const i = document.createElement('i');
  i.style.background = color;
  return h('span', [i, text]);
}
