/** 报告页: 校核结论、不合格桩号明细表、截图取证, 以及多方案(改边坡前后)对比 */
import { h, clear, badge } from '../dom';
import { store } from '../../store';
import { storage } from '../../storage';
import { buildAlignment3D } from '../app-context';
import { HighwayScene } from '../../babylon/highway-scene';
import { formatStation } from '../../core/math-utils';
import type { CheckRun, ScreenshotRecord } from '../../types';

export function renderReportPage(root: HTMLElement): void {
  clear(root);
  const s = store.getState();
  root.append(
    h('h1', { className: 'page-title' }, ['视距校核报告']),
    h('p', { className: 'page-sub' }, ['汇总校核结论与不合格桩号, 支持三维截图取证; 多次校核(改边坡前后)可在此对比。']),
  );
  if (!s.project) {
    root.append(h('div', { className: 'alert alert-warn' }, ['请先创建或打开项目。']));
    return;
  }

  // 历史校核选择
  const runsCard = h('div', { className: 'card' });
  runsCard.append(h('h3', {}, ['校核方案选择']));
  const runSelect = h('select', {}) as HTMLSelectElement;
  const runs = store.getState().runs;
  if (runs.length === 0) {
    runsCard.append(h('div', { className: 'alert alert-warn' }, ['尚无校核记录, 请先到「视距校核」页运行计算。']));
  } else {
    runs.forEach((r, i) => {
      runSelect.append(h('option', { value: String(i), selected: r.id === s.latestRun?.id }, [
        `${r.schemeNote} | ${new Date(r.startedAt).toLocaleString('zh-CN')} | ${r.results.filter((x) => !x.pass).length} 不合格`,
      ]));
    });
    runsCard.append(h('div', { className: 'field' }, [h('label', ['选择校核记录']), runSelect]));
  }
  root.append(runsCard);

  let currentRun: CheckRun | null = s.latestRun;
  const detailCard = h('div', { className: 'card' });
  const shotCard = h('div', { className: 'card' });
  const compareCard = h('div', { className: 'card' });
  root.append(detailCard, shotCard, compareCard);

  if (currentRun) renderDetail(currentRun);
  renderCompare();

  runSelect.addEventListener('change', () => {
    currentRun = runs[parseInt(runSelect.value, 10)] ?? null;
    if (currentRun) renderDetail(currentRun);
  });

  function renderDetail(run: CheckRun): void {
    clear(detailCard);
    const failed = run.results.filter((r) => !r.pass);
    const minSD = Math.min(...run.results.map((r) => r.availableSightDistance));
    detailCard.append(
      h('h3', {}, ['校核结论']),
      h('div', { className: 'stat-grid' }, [
        stat('设计速度', `${run.designSpeed} km/h`),
        stat('工况', run.condition === 'day' ? '白天' : run.condition === 'night' ? '夜间车灯' : `雾天(${run.fogVisibility}m)`),
        stat('要求视距', `${run.requiredSD} m`),
        stat('最小可用视距', `${minSD.toFixed(1)} m`, minSD < run.requiredSD ? 'bad' : 'ok'),
        stat('不合格桩号', String(failed.length), failed.length ? 'bad' : 'ok'),
        stat('计算耗时', `${run.elapsedMs} ms`),
      ]),
      h('div', { className: `alert ${failed.length ? 'alert-error' : 'alert-info'}` }, [
        failed.length
          ? `结论: 共 ${failed.length} 个桩号停车视距不满足规范要求, 需放缓边坡/移除遮挡或调整线形。`
          : '结论: 全线停车视距满足规范要求。',
      ]),
    );

    // 不合格明细表
    const rows = failed.map((r) =>
      h('tr', {}, [
        h('td', [formatStation(r.station)]),
        h('td', [`${r.availableSightDistance.toFixed(1)}`]),
        h('td', [`${run.requiredSD}`]),
        h('td', [kindLabel(r.obstructionKind ?? '')]),
        h('td', [r.obstructionDistance !== null ? `${r.obstructionDistance}` : '-']),
        h('td', [badge('不合格', 'bad')]),
        h('td', [h('button', {
          className: 'btn small',
          onClick: () => {
            store.set({ page: 'sight-check', driveStation: r.station });
          },
        }, ['查看三维'])]),
      ]),
    );
    detailCard.append(h('h3', {}, ['不合格桩号明细']), h('div', { className: 'table-wrap' }, [
      h('table', { className: 'data-table' }, [
        h('thead', {}, [h('tr', {}, [
          h('th', ['桩号']), h('th', ['可用视距(m)']), h('th', ['要求(m)']),
          h('th', ['遮挡物']), h('th', ['遮挡距离(m)']), h('th', ['判定']), h('th', ['操作']),
        ])]),
        h('tbody', {}, rows),
      ]),
    ]));
  }

  // 截图: 离屏渲染该桩号三维场景并截图
  async function renderShotCard(): Promise<void> {
    clear(shotCard);
    if (!currentRun) return;
    shotCard.append(h('h3', {}, ['截图取证']));
    const shots = await storage.listScreenshots(currentRun.id);
    const grid = h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px' });
    shotCard.append(grid);
    for (const shot of shots) {
      grid.append(h('div', {}, [
        h('img', { src: shot.dataUrl, className: 'report-shot', alt: shot.caption }),
        h('div', { className: 'muted', style: 'font-size:12px' }, [shot.caption]),
      ]));
    }
    if (shots.length === 0) shotCard.append(h('p', { className: 'muted' }, ['暂无截图。可对不合格桩号三维取证:']));

    const stInput = h('input', { type: 'number', value: currentRun.results.find((r) => !r.pass)?.station ?? 0 }) as HTMLInputElement;
    const capInput = h('input', { value: '视距不足现场' }) as HTMLInputElement;
    const shotBtn = h('button', { className: 'btn' }, ['生成截图']);
    shotBtn.addEventListener('click', () => void takeShot());
    shotCard.append(h('div', { className: 'form-grid', style: 'margin-top:10px' }, [
      h('div', { className: 'field' }, [h('label', ['截图桩号']), stInput]),
      h('div', { className: 'field' }, [h('label', ['说明']), capInput]),
    ]), h('div', { className: 'btn-row' }, [shotBtn]));

    async function takeShot(): Promise<void> {
      try {
        const built = buildAlignment3D();
        // 离屏 canvas
        const off = document.createElement('canvas');
        off.width = 960;
        off.height = 540;
        const sc = new HighwayScene(off);
        sc.renderAlignment(built.align, built.xs, built.dem);
        sc.applyCondition(currentRun!.condition, currentRun!.fogVisibility ?? 100);
        sc.focusStation(parseFloat(stInput.value) || 0, built.align);
        await new Promise((r) => setTimeout(r, 120));
        const dataUrl = sc.screenshot();
        sc.dispose();
        const rec: ScreenshotRecord = {
          id: `shot_${Date.now().toString(36)}`,
          runId: currentRun!.id,
          station: parseFloat(stInput.value) || 0,
          dataUrl,
          caption: `${formatStation(parseFloat(stInput.value) || 0)} ${capInput.value}`,
          createdAt: Date.now(),
        };
        await storage.saveScreenshot(rec);
        await renderShotCard();
      } catch (err) {
        shotCard.append(h('div', { className: 'alert alert-error' }, [
          `截图失败: ${err instanceof Error ? err.message : String(err)}`,
        ]));
      }
    }
  }
  void renderShotCard();

  /** 方案对比: 取最近两次校核, 对比不合格数与最小视距 */
  function renderCompare(): void {
    clear(compareCard);
    compareCard.append(h('h3', {}, ['方案对比(改边坡前后)']));
    if (runs.length < 2) {
      compareCard.append(h('div', { className: 'alert alert-info' }, [
        '修改横断面(如放缓边坡坡率)后重新校核, 系统会保留历次记录, 这里自动对比最近两次方案。',
      ]));
      return;
    }
    const a = runs[1];
    const b = runs[0];
    const sum = (r: CheckRun) => ({
      fail: r.results.filter((x) => !x.pass).length,
      min: Math.min(...r.results.map((x) => x.availableSightDistance)),
      avg: r.results.reduce((x, y) => x + y.availableSightDistance, 0) / r.results.length,
    });
    const sa = sum(a);
    const sb = sum(b);
    compareCard.append(h('div', { className: 'table-wrap' }, [
      h('table', { className: 'data-table' }, [
        h('thead', {}, [h('tr', {}, [h('th', ['指标']), h('th', ['方案一(先)']), h('th', ['方案二(后)']), h('th', ['变化'])])]),
        h('tbody', {}, [
          cmpRow('不合格桩号', String(sa.fail), String(sb.fail), sb.fail - sa.fail, true),
          cmpRow('最小视距(m)', sa.min.toFixed(1), sb.min.toFixed(1), sb.min - sa.min, false),
          cmpRow('平均视距(m)', sa.avg.toFixed(1), sb.avg.toFixed(1), sb.avg - sa.avg, false),
        ]),
      ]),
    ]));
  }

  function cmpRow(label: string, a: string, b: string, delta: number, lowerBetter: boolean): HTMLTableRowElement {
    const improved = lowerBetter ? delta < 0 : delta > 0;
    return h('tr', {}, [
      h('td', [label]),
      h('td', [a]),
      h('td', [b]),
      h('td', [badge(delta === 0 ? '持平' : improved ? '改善' : '恶化', delta === 0 ? 'info' : improved ? 'ok' : 'bad')]),
    ]);
  }

  function stat(lbl: string, num: string, cls = ''): HTMLElement {
    return h('div', { className: `stat ${cls}` }, [
      h('div', { className: 'num' }, [num]),
      h('div', { className: 'lbl' }, [lbl]),
    ]);
  }
}

function kindLabel(k: string): string {
  const m: Record<string, string> = {
    'cut-slope': '挖方边坡',
    barrier: '护栏/挡墙',
    green: '中分带绿化',
    'crest-curve': '凸形竖曲线',
    terrain: '地形(DEM)',
    'fill-slope': '填方边坡',
  };
  return m[k] ?? k;
}
