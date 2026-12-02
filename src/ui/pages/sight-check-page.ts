/** 视距校核页: 三工况 Worker 计算、结果统计、不合格桩号列表、遮挡详情与驾驶员漫游 */
import { h, clear, badge } from '../dom';
import { store } from '../../store';
import { buildAlignment3D, requiredSD, workerClient } from '../app-context';
import { storage } from '../../storage';
import { HighwayScene, describeObstruction } from '../../babylon/highway-scene';
import { formatStation } from '../../core/math-utils';
import type { CheckRun, SightCondition } from '../../types';

const CONDITIONS: { id: SightCondition; label: string }[] = [
  { id: 'day', label: '白天' },
  { id: 'night', label: '夜间车灯' },
  { id: 'fog', label: '雾天' },
];

export function renderSightCheckPage(root: HTMLElement): void {
  clear(root);
  const s = store.getState();
  root.append(
    h('h1', { className: 'page-title' }, ['视距校核']),
    h('p', { className: 'page-sub' }, ['按设计速度逐桩计算停车视距(视点高 1.2m / 物高 0.1m), 计算在 Web Worker 中执行, 不阻塞界面。']),
  );
  if (!s.project) {
    root.append(h('div', { className: 'alert alert-warn' }, ['请先创建或打开项目。']));
    return;
  }

  // 视角模式: 校核标注视图(默认) / 驾驶员漫游
  let mode: 'check' | 'drive' = 'check';
  const modeSeg = h('div', { className: 'seg-group' }, [
    h('button', {
      className: 'active',
      onClick: () => switchMode('check'),
    }, ['校核标注视图']),
    h('button', {
      onClick: () => switchMode('drive'),
    }, ['驾驶员视角漫游']),
  ]);
  const modeHost = h('div', {});
  root.append(
    h('h1', { className: 'page-title' }, ['视距校核']),
    h('p', { className: 'page-sub' }, ['按设计速度逐桩计算停车视距(视点高 1.2m / 物高 0.1m), 计算在 Web Worker 中执行, 不阻塞界面。']),
    modeSeg,
    modeHost,
  );

  function switchMode(next: 'check' | 'drive'): void {
    mode = next;
    modeSeg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', (i === 0) === (next === 'check')));
    if (next === 'drive') {
      // 延迟加载避免与本页 Babylon 实例冲突
      void import('./drive-page').then(({ renderDrivePage }) => renderDrivePage(modeHost));
    } else {
      renderCheckMode();
    }
  }

  renderCheckMode();

  function renderCheckMode(): void {
    clear(modeHost);
    renderSightCheckBody(modeHost);
  }
}

/** 视距校核主体(标注视图), 由页面外壳在 check 模式下挂载 */
function renderSightCheckBody(root: HTMLElement): void {
  const s = store.getState();
  if (!s.project) {
    root.append(h('div', { className: 'alert alert-warn' }, ['请先创建或打开项目。']));
    return;
  }
  // 工况与参数
  const ctrlCard = h('div', { className: 'card' });
  const segGroup = h('div', { className: 'seg-group' });
  CONDITIONS.forEach((c) => {
    const btn = h('button', {
      className: s.condition === c.id ? 'active' : '',
      onClick: () => {
        store.set({ condition: c.id });
        renderSightCheckPage(root);
      },
    }, [c.label]);
    segGroup.append(btn);
  });
  const fogInput = h('input', { type: 'number', value: s.fogVisibility, min: 20, max: 500 }) as HTMLInputElement;
  ctrlCard.append(
    h('h3', {}, ['校核工况']),
    segGroup,
    h('div', { className: 'form-grid' }, [
      h('div', { className: 'field' }, [
        h('label', ['规范要求停车视距 (m)']),
        h('input', { value: requiredSD(), disabled: true }),
      ]),
      h('div', { className: 'field' }, [
        h('label', ['雾天能见度 (m), 仅雾天生效']),
        fogInput,
      ]),
      h('div', { className: 'field' }, [
        h('label', ['逐桩间距 (m)']),
        h('input', { value: s.project.stationInterval, disabled: true }),
      ]),
      h('div', { className: 'field' }, [
        h('label', ['鳍面间距 (m)']),
        h('input', { value: s.project.finInterval, disabled: true }),
      ]),
    ]),
  );

  const progressWrap = h('div', {});
  const runBtn = h('button', { className: 'btn' }, ['开始视距校核']) as HTMLButtonElement;
  runBtn.addEventListener('click', () => {
    fogInput.dispatchEvent(new Event('change'));
    void runCheck();
  });
  ctrlCard.append(h('div', { className: 'btn-row' }, [runBtn]), progressWrap);
  root.append(ctrlCard);

  // 统计区
  const statsCard = h('div', { className: 'card' });
  root.append(statsCard);

  // 三维 + 列表
  const layout = h('div', { className: 'viewer-layout' });
  const canvasWrap = h('div', { className: 'canvas-wrap' });
  const canvas = h('canvas', {}) as HTMLCanvasElement;
  canvasWrap.append(canvas);
  const sidePanel = h('div', { className: 'control-panel' });
  layout.append(canvasWrap, sidePanel);
  root.append(layout);

  let scene: HighwayScene | null = null;
  let align = null as ReturnType<typeof buildAlignment3D>['align'] | null;

  try {
    const built = buildAlignment3D();
    align = built.align;
    scene = new HighwayScene(canvas);
    scene.renderAlignment(built.align, built.xs, built.dem);
    scene.applyCondition(s.condition, s.fogVisibility);
    if (s.latestRun) {
      scene.renderCheckResult(s.latestRun, built.align);
      renderStats(s.latestRun);
      renderList(s.latestRun);
    }
  } catch (err) {
    canvasWrap.append(h('div', { className: 'alert alert-error', style: 'margin:20px' }, [
      `场景初始化失败: ${err instanceof Error ? err.message : String(err)}`,
    ]));
  }

  async function runCheck(): Promise<void> {
    if (!scene || !align) return;
    const st = store.getState();
    store.set({ checking: true, checkProgress: 0 });
    runBtn.disabled = true;
    clear(progressWrap);
    const bar = h('div', { className: 'progress' }, [h('div', { style: 'width:0%' })]);
    const lbl = h('div', { className: 'muted' }, ['Worker 计算中…']);
    progressWrap.append(bar, lbl);

    try {
      const run = await workerClient.runCheck(
        {
          horizontalPIs: st.horizontalPIs,
          verticalPVIs: st.verticalPVIs,
          crossSections: st.crossSections,
          dem: st.dem,
          designSpeed: st.project!.designSpeed,
          condition: st.condition,
          requiredSD: requiredSD(),
          stationInterval: st.project!.stationInterval,
          finInterval: st.project!.finInterval,
          eyeLaneOffset: 3.0,
          targetLaneOffset: 3.0,
          fogVisibility: st.condition === 'fog' ? parseFloat(fogInput.value) || 100 : null,
          schemeNote: `${CONDITIONS.find((c) => c.id === st.condition)?.label}工况`,
          projectId: st.project!.id,
        },
        (pct) => {
          (bar.firstElementChild as HTMLElement).style.width = `${(pct * 100).toFixed(0)}%`;
          lbl.textContent = `Worker 计算中… ${(pct * 100).toFixed(0)}%`;
        },
      );
      await storage.saveRun(run);
      const runs = [run, ...store.getState().runs];
      store.set({ latestRun: run, runs, checking: false, checkProgress: 1 });
      scene!.applyCondition(st.condition, parseFloat(fogInput.value) || 100);
      scene!.renderCheckResult(run, align!);
      renderStats(run);
      renderList(run);
      lbl.textContent = `完成: ${run.stationCount} 桩, 耗时 ${run.elapsedMs} ms`;
      runBtn.disabled = false;
    } catch (err) {
      store.set({ checking: false });
      runBtn.disabled = false;
      progressWrap.append(h('div', { className: 'alert alert-error' }, [
        `校核失败: ${err instanceof Error ? err.message : String(err)}`,
      ]));
    }
  }

  function renderStats(run: CheckRun): void {
    clear(statsCard);
    const failed = run.results.filter((r) => !r.pass);
    const passRate = ((run.results.length - failed.length) / run.results.length) * 100;
    const minSD = Math.min(...run.results.map((r) => r.availableSightDistance));
    const kindCount: Record<string, number> = {};
    for (const r of failed) {
      const k = r.obstructionKind ?? 'unknown';
      kindCount[k] = (kindCount[k] ?? 0) + 1;
    }
    statsCard.append(
      h('h3', {}, [`最近校核 — ${run.schemeNote} (${new Date(run.startedAt).toLocaleTimeString('zh-CN')})`]),
      h('div', { className: 'stat-grid' }, [
        stat('校核桩数', String(run.stationCount), ''),
        stat('不合格桩号', String(failed.length), failed.length ? 'bad' : 'ok'),
        stat('合格率', `${passRate.toFixed(1)}%`, ''),
        stat('最小可用视距', `${minSD.toFixed(1)} m`, minSD < run.requiredSD ? 'bad' : 'ok'),
        stat('计算耗时', `${run.elapsedMs} ms`, ''),
      ]),
      h('div', { className: 'alert alert-info' }, [
        '遮挡类型分布: ' +
          (Object.keys(kindCount).length
            ? Object.entries(kindCount).map(([k, n]) => `${k}×${n}`).join(' , ')
            : '无遮挡'),
      ]),
    );
  }

  function renderList(run: CheckRun): void {
    clear(sidePanel);
    const failed = run.results.filter((r) => !r.pass);
    sidePanel.append(
      h('h4', {}, [`不合格桩号 (${failed.length})`]),
      h('input', { placeholder: '筛选桩号…', id: 'st-filter' }),
    );
    const list = h('div', { style: 'margin-top:8px' });
    sidePanel.append(list);
    drawRows(failed);

    const filter = sidePanel.querySelector('#st-filter') as HTMLInputElement;
    filter.addEventListener('input', () => {
      const q = filter.value;
      drawRows(failed.filter((r) => formatStation(r.station).includes(q) || String(r.station).includes(q)));
    });

    function drawRows(rows: typeof failed): void {
      clear(list);
      if (rows.length === 0) {
        list.append(h('p', { className: 'muted' }, ['全部合格, 无不合格桩号。']));
        return;
      }
      for (const r of rows.slice(0, 200)) {
        const item = h('div', {
          style: 'padding:8px 10px;border-bottom:1px solid #eef1f5;cursor:pointer',
          onClick: () => {
            if (scene && align) {
              scene.focusStation(r.station, align);
              store.set({ driveStation: r.station });
            }
          },
        }, [
          h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, [
            h('strong', [formatStation(r.station)]),
            badge('不足', 'bad'),
          ]),
          h('div', { className: 'muted', style: 'font-size:12px;margin-top:3px' }, [
            `${describeObstruction(r)}; 可用 ${r.availableSightDistance}m / 要求 ${run.requiredSD}m`,
          ]),
        ]);
        list.append(item);
      }
      if (rows.length > 200) list.append(h('p', { className: 'muted' }, [`仅显示前 200 条, 共 ${rows.length} 条`]));
    }
  }

  function stat(lbl: string, num: string, cls: string): HTMLElement {
    return h('div', { className: `stat ${cls}` }, [
      h('div', { className: 'num' }, [num]),
      h('div', { className: 'lbl' }, [lbl]),
    ]);
  }

  // 卸载释放
  const observer = new MutationObserver(() => {
    if (!document.body.contains(canvas)) {
      scene?.dispose();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
