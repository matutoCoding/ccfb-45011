/** 横断面页: 按桩号区间管理横断面模板, 可视化轮廓折线, 支持挖/填方与参数化重建 */
import { h, clear, badge } from '../dom';
import { store } from '../../store';
import { persistAll } from '../app-context';
import { CrossSectionModel } from '../../core/cross-section';
import { buildStandardTemplate } from '../../core/cross-section';
import { uid, formatStation } from '../../core/math-utils';
import type { CrossSectionTemplate } from '../../types';

export function renderCrossSectionPage(root: HTMLElement): void {
  clear(root);
  const s = store.getState();
  root.append(
    h('h1', { className: 'page-title' }, ['横断面设计']),
    h('p', { className: 'page-sub' }, ['按桩号区间设置路幅、超高横坡、边坡、护栏与中分带绿化; 轮廓折线用于三维视距鳍面求交。']),
  );
  if (!s.project) {
    root.append(h('div', { className: 'alert alert-warn' }, ['请先创建或打开项目。']));
    return;
  }

  // 模板列表
  const listCard = h('div', { className: 'card' });
  listCard.append(h('h3', {}, [`横断面模板 (${s.crossSections.length})`]));
  const listWrap = h('div', {});
  listCard.append(listWrap);
  root.append(listCard);

  // 参数化新建
  const buildCard = h('div', { className: 'card' });
  buildCard.append(h('h3', {}, ['参数化生成标准模板']));
  const startSt = h('input', { type: 'number', value: 0 }) as HTMLInputElement;
  const endSt = h('input', { type: 'number', value: 2000 }) as HTMLInputElement;
  const laneW = h('input', { type: 'number', value: 3.75, step: 0.25 }) as HTMLInputElement;
  const laneN = h('input', { type: 'number', value: 2 }) as HTMLInputElement;
  const barrierH = h('input', { type: 'number', value: 1.1, step: 0.1 }) as HTMLInputElement;
  const medianW = h('input', { type: 'number', value: 2.0, step: 0.5 }) as HTMLInputElement;
  const slopeH = h('input', { type: 'number', value: 8 }) as HTMLInputElement;
  const slopeRatio = h('input', { type: 'number', value: 0.75, step: 0.05 }) as HTMLInputElement;
  const se = h('input', { type: 'number', value: 0.04, step: 0.01 }) as HTMLInputElement;
  const isCut = h('select', {}, [
    h('option', { value: 'cut', selected: true }, ['挖方(内侧边坡近, 易挡视距)']),
    h('option', { value: 'fill' }, ['填方(边坡向外下斜)']),
  ]) as HTMLSelectElement;

  buildCard.append(
    h('div', { className: 'form-grid' }, [
      field('起始桩号', startSt), field('结束桩号', endSt),
      field('车道宽 (m)', laneW), field('单幅车道数', laneN),
      field('护栏高 (m)', barrierH), field('中分带宽 (m)', medianW),
      field('边坡单级高 (m)', slopeH), field('边坡坡率(1:n)', slopeRatio),
      field('超高横坡', se), field('断面形式', isCut),
    ]),
    h('div', { className: 'btn-row' }, [
      h('button', { className: 'btn', onClick: () => buildTemplate() }, ['生成并添加模板']),
      h('button', { className: 'btn secondary', onClick: () => void persistAll().then(renderList) }, ['保存横断面']),
    ]),
  );
  root.append(buildCard);

  // 轮廓预览
  const previewCard = h('div', { className: 'card' });
  previewCard.append(h('h3', {}, ['轮廓预览(当前桩号生效模板)']));
  root.append(previewCard);

  function field(label: string, input: HTMLElement): HTMLElement {
    return h('div', { className: 'field' }, [h('label', {}, [label]), input]);
  }

  function buildTemplate(): void {
    const tpl = buildStandardTemplate({
      id: uid('xs'),
      name: `模板${store.getState().crossSections.length + 1}`,
      startStation: parseFloat(startSt.value),
      endStation: parseFloat(endSt.value),
      laneWidth: parseFloat(laneW.value),
      laneCount: parseInt(laneN.value, 10),
      shoulderWidth: 2.5,
      barrierHeight: parseFloat(barrierH.value),
      medianWidth: parseFloat(medianW.value),
      medianGreenHeight: 0.6,
      cutSlopeHeight: parseFloat(slopeH.value),
      cutSlopeRatio: parseFloat(slopeRatio.value),
      superelevation: parseFloat(se.value),
      isCut: isCut.value === 'cut',
    });
    store.set({ crossSections: [...store.getState().crossSections, tpl] });
    renderList();
  }

  function renderList(): void {
    clear(listWrap);
    const list = store.getState().crossSections;
    if (list.length === 0) {
      listWrap.append(h('p', { className: 'muted' }, ['暂无模板, 用下方表单生成。']));
      return;
    }
    const rows = list.map((t, idx) =>
      h('tr', {}, [
        h('td', [t.name]),
        h('td', [`${formatStation(t.startStation)} ~ ${formatStation(t.endStation)}`]),
        h('td', [badge(t.left.some((p) => p.kind === 'slope') ? '含边坡' : '一般', 'info')]),
        h('td', [badge(t.left.some((p) => p.kind === 'barrier') ? '有护栏' : '无护栏', t.left.some((p) => p.kind === 'barrier') ? 'warn' : 'ok')]),
        h('td', [badge(t.left.some((p) => p.kind === 'green') ? '有绿化' : '无绿化', 'ok')]),
        h('td', [String(t.left.length + t.right.length)]),
        h('td', [h('button', {
          className: 'btn small danger',
          onClick: () => {
            store.set({ crossSections: store.getState().crossSections.filter((_, i) => i !== idx) });
            renderList();
          },
        }, ['删除'])]),
      ]),
    );
    listWrap.append(h('div', { className: 'table-wrap' }, [
      h('table', { className: 'data-table' }, [
        h('thead', {}, [h('tr', {}, [
          h('th', ['模板']), h('th', ['桩号区间']), h('th', ['边坡']),
          h('th', ['护栏']), h('th', ['绿化']), h('th', ['轮廓点数']), h('th', ['操作']),
        ])]),
        h('tbody', {}, rows),
      ]),
    ]));
    renderPreview(list[0]);
  }

  /** 用内联 SVG 绘制横断面轮廓(offset 横, dz 纵) */
  function renderPreview(t: CrossSectionTemplate): void {
    clear(previewCard);
    previewCard.append(h('h3', {}, [`轮廓预览 — ${t.name}`]));
    const model = new CrossSectionModel(store.getState().crossSections);
    const sec = model.sectionAt((t.startStation + t.endStation) / 2);
    const W = 640;
    const H = 260;
    const offsets = sec.map((p) => p.offset);
    const dzs = sec.map((p) => p.dz);
    const minO = Math.min(...offsets);
    const maxO = Math.max(...offsets);
    const minZ = Math.min(...dzs) - 1;
    const maxZ = Math.max(...dzs) + 1;
    const sx = (o: number) => ((o - minO) / (maxO - minO)) * (W - 60) + 30;
    const sy = (z: number) => H - 30 - ((z - minZ) / (maxZ - minZ)) * (H - 60);
    const path = sec.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.offset).toFixed(1)},${sy(p.dz).toFixed(1)}`).join(' ');
    const colorOf: Record<string, string> = {
      road: '#5b6470', shoulder: '#8a929c', barrier: '#d64545', slope: '#8c6a3f',
      'fill-slope': '#a8895a', green: '#2e9e5b', ditch: '#6b7280', terrain: '#6b8f4e',
    };
    const dots = sec.map((p) =>
      `<circle cx="${sx(p.offset).toFixed(1)}" cy="${sy(p.dz).toFixed(1)}" r="3" fill="${colorOf[p.kind] ?? '#333'}"/>`,
    ).join('');
    const svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:${H}px;background:#fafbfc;border:1px solid var(--border);border-radius:6px">
      <path d="${path}" fill="none" stroke="#2d6cdf" stroke-width="2"/>
      ${dots}
      <line x1="${sx(0)}" y1="20" x2="${sx(0)}" y2="${H - 20}" stroke="#bbb" stroke-dasharray="4 4"/>
      <text x="${sx(0) + 4}" y="32" fill="#888" font-size="11">中线</text>
    </svg>`;
    const wrap = h('div', { innerHTML: svg });
    previewCard.append(wrap);
    const legend = h('div', { className: 'legend' }, [
      ...Object.entries(colorOf).map(([k, c]) => {
        const dot = document.createElement('i');
        dot.style.background = c;
        return h('span', [dot, k]);
      }),
    ]);
    previewCard.append(legend);
  }

  renderList();
}
