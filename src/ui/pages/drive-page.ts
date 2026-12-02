/** 驾驶员视角漫游页: 沿路行驶, 白天/夜间车灯/雾天三工况, 桩号滑块与自动播放 */
import { h, clear } from '../dom';
import { store } from '../../store';
import { buildAlignment3D } from '../app-context';
import { HighwayScene } from '../../babylon/highway-scene';
import { formatStation } from '../../core/math-utils';
import type { SightCondition } from '../../types';

const CONDITIONS: { id: SightCondition; label: string }[] = [
  { id: 'day', label: '白天' },
  { id: 'night', label: '夜间车灯' },
  { id: 'fog', label: '雾天' },
];

export function renderDrivePage(root: HTMLElement): void {
  clear(root);
  const s = store.getState();
  root.append(
    h('h1', { className: 'page-title' }, ['驾驶员视角漫游']),
    h('p', { className: 'page-sub' }, ['相机置于驾驶员视点(高 1.2m)沿路行驶, 切换白天、夜间车灯、雾天三种行车条件。']),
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
  let station = s.driveStation;
  let playing = false;
  let timer = 0;
  let condition = s.condition;
  let fogVis = s.fogVisibility;

  try {
    const built = buildAlignment3D();
    const { align } = built;
    scene = new HighwayScene(canvas);
    scene.renderAlignment(align, built.xs, built.dem);
    scene.applyCondition(condition, fogVis);
    updateView();

    // 工况切换
    panel.append(h('h4', {}, ['行车工况']));
    const seg = h('div', { className: 'seg-group' });
    CONDITIONS.forEach((c) => {
      seg.append(h('button', {
        className: condition === c.id ? 'active' : '',
        onClick: () => {
          condition = c.id;
          store.set({ condition: c.id });
          scene?.applyCondition(c.id, fogVis);
          seg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', CONDITIONS[i].id === c.id));
        },
      }, [c.label]));
    });
    panel.append(seg);

    const fogInput = h('input', { type: 'range', min: 30, max: 300, value: fogVis }) as HTMLInputElement;
    const fogLbl = h('div', { className: 'muted' }, [`雾天能见度: ${fogVis} m`]);
    fogInput.addEventListener('input', () => {
      fogVis = parseFloat(fogInput.value);
      fogLbl.textContent = `雾天能见度: ${fogVis} m`;
      store.set({ fogVisibility: fogVis });
      if (condition === 'fog') scene?.applyCondition('fog', fogVis);
    });
    panel.append(h('div', { className: 'field' }, [h('label', ['能见度(雾天)']), fogInput, fogLbl]));

    // 桩号控制
    const stLbl = h('h4', { style: 'margin-top:16px' }, [formatStation(station)]);
    const slider = h('input', {
      type: 'range', min: 0, max: align.length, value: station, step: 5,
    }) as HTMLInputElement;
    slider.addEventListener('input', () => {
      station = parseFloat(slider.value);
      store.set({ driveStation: station });
      updateView();
      stLbl.textContent = formatStation(station);
    });
    panel.append(stLbl, h('div', { className: 'range-row' }, [slider]));

    // 播放控制
    const playBtn = h('button', { className: 'btn' }, ['▶ 开始行驶']) as HTMLButtonElement;
    const speedInput = h('select', {}, [
      h('option', { value: '20' }, ['20 m/s (72km/h)']),
      h('option', { value: '25', selected: true }, ['25 m/s (90km/h)']),
      h('option', { value: '33' }, ['33 m/s (120km/h)']),
    ]) as HTMLSelectElement;
    const resetBtn = h('button', { className: 'btn secondary' }, ['回到起点']);
    playBtn.addEventListener('click', () => {
      playing = !playing;
      playBtn.textContent = playing ? '⏸ 暂停' : '▶ 开始行驶';
      if (playing) tick();
    });
    resetBtn.addEventListener('click', () => {
      station = 0;
      slider.value = '0';
      updateView();
      stLbl.textContent = formatStation(station);
    });
    panel.append(h('div', { className: 'btn-row' }, [playBtn]), h('div', { className: 'field', style: 'margin-top:10px' }, [h('label', ['行驶速度']), speedInput]));

    function tick(): void {
      if (!playing) return;
      const v = parseFloat(speedInput.value);
      station += v * 0.1; // 100ms 刷新
      if (station >= align.length) {
        station = align.length;
        playing = false;
        playBtn.textContent = '▶ 开始行驶';
      }
      slider.value = String(station);
      stLbl.textContent = formatStation(station);
      updateView();
      timer = window.setTimeout(tick, 100);
    }

    function updateView(): void {
      scene?.setDriveView(station, align, 3.0);
    }
  } catch (err) {
    canvasWrap.append(h('div', { className: 'alert alert-error', style: 'margin:20px' }, [
      `漫游初始化失败: ${err instanceof Error ? err.message : String(err)}`,
    ]));
  }

  const observer = new MutationObserver(() => {
    if (!document.body.contains(canvas)) {
      window.clearTimeout(timer);
      scene?.dispose();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
