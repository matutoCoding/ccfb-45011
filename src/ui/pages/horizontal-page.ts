/** 平面线形页: 交点(JD)坐标/半径编辑, 缓和曲线自动计算, 曲线要素与解算校验 */
import { h, clear, badge } from '../dom';
import { store } from '../../store';
import { persistAll } from '../app-context';
import { HorizontalAlignmentModel } from '../../core/horizontal';
import { uid, formatStation, RAD2DEG } from '../../core/math-utils';
import type { HorizontalPI } from '../../types';

export function renderHorizontalPage(root: HTMLElement): void {
  clear(root);
  const s = store.getState();
  root.append(
    h('h1', { className: 'page-title' }, ['平面线形']),
    h('p', { className: 'page-sub' }, ['录入交点坐标与圆曲线半径; 缓和曲线长填 -1 按设计速度自动计算, 0 表示不设缓和曲线(纯圆)。']),
  );

  if (!s.project) {
    root.append(h('div', { className: 'alert alert-warn' }, ['请先在「项目」页创建或打开项目。']));
    return;
  }

  const card = h('div', { className: 'card' });
  card.append(h('h3', {}, [`交点表 (${s.horizontalPIs.length})`]));
  const tableWrap = h('div', { className: 'table-wrap' });
  card.append(tableWrap);

  card.append(h('div', { className: 'btn-row' }, [
    h('button', { className: 'btn', onClick: () => addPI() }, ['添加交点']),
    h('button', { className: 'btn secondary', onClick: () => void persistAll().then(() => render()) }, ['保存线形']),
  ]));
  root.append(card);

  // 解算结果
  const resultCard = h('div', { className: 'card' });
  root.append(resultCard);

  function render(): void {
    renderTable();
    renderResult();
  }

  function renderTable(): void {
    clear(tableWrap);
    const head = h('thead', {}, [h('tr', {}, [
      h('th', {}, ['交点']), h('th', {}, ['X (m)']), h('th', {}, ['Y (m)']),
      h('th', {}, ['半径 R (m)']), h('th', {}, ['缓和曲线长 (m)']), h('th', {}, ['操作']),
    ])]);
    const body = h('tbody', {});
    s.horizontalPIs.forEach((pi, idx) => {
      const tr = h('tr', {});
      const upd = (patch: Partial<HorizontalPI>) => {
        const next = [...store.getState().horizontalPIs];
        next[idx] = { ...next[idx], ...patch };
        store.set({ horizontalPIs: next });
        renderResult();
      };
      const numCell = (val: number, patch: (v: number) => void): HTMLTableCellElement =>
        h('td', [numInput(val, patch)]);
      tr.append(
        h('td', [Object.assign(document.createTextNode(pi.name))]),
        numCell(pi.x, (x) => upd({ x })),
        numCell(pi.y, (y) => upd({ y })),
        numCell(pi.radius, (radius) => upd({ radius })),
        numCell(pi.spiralLength, (spiralLength) => upd({ spiralLength })),
        h('td', [h('button', {
          className: 'btn small danger',
          onClick: () => {
            const next = store.getState().horizontalPIs.filter((_, i) => i !== idx);
            store.set({ horizontalPIs: next });
            render();
          },
        }, ['删除'])]),
      );
      body.append(tr);
    });
    tableWrap.append(h('table', { className: 'data-table' }, [head, body]));
  }

  function numInput(val: number, on: (v: number) => void): HTMLInputElement {
    const inp = h('input', { type: 'number', value: val, step: 'any' }) as HTMLInputElement;
    inp.addEventListener('input', () => {
      const v = parseFloat(inp.value);
      if (!Number.isNaN(v)) on(v);
    });
    return inp;
  }

  function addPI(): void {
    const n = s.horizontalPIs.length;
    const last = s.horizontalPIs[n - 1];
    const pi: HorizontalPI = {
      id: uid('pi'),
      name: `JD${n}`,
      x: last ? last.x + 200 : 0,
      y: last ? last.y + 800 : 0,
      radius: 300,
      spiralLength: -1,
    };
    store.set({ horizontalPIs: [...store.getState().horizontalPIs, pi] });
    render();
  }

  function renderResult(): void {
    clear(resultCard);
    const pis = store.getState().horizontalPIs;
    if (pis.length < 2) {
      resultCard.append(h('p', { className: 'muted' }, ['至少需要 2 个交点才能解算。']));
      return;
    }
    try {
      const model = new HorizontalAlignmentModel(pis, store.getState().project!.designSpeed, 0);
      resultCard.append(
        h('h3', {}, ['解算结果']),
        h('div', { className: 'stat-grid' }, [
          stat('全线总长', `${model.data.totalLength.toFixed(1)} m`),
          stat('平曲线个数', String(model.data.elements.length)),
          stat('起点桩号', formatStation(model.data.startStation)),
          stat('终点桩号', formatStation(model.data.totalLength)),
        ]),
      );
      for (const w of model.warnings) {
        resultCard.append(h('div', { className: `alert alert-${w.level === 'error' ? 'error' : 'warn'}` }, [
          `${w.piName ? `[${w.piName}] ` : ''}${w.message}`,
        ]));
      }
      const rows = model.data.elements.map((el) =>
        h('tr', {}, [
          h('td', [el.piName]),
          h('td', [String(el.radius)]),
          h('td', [String(el.spiralIn)]),
          h('td', [`${(el.deflection * RAD2DEG).toFixed(3)}°`]),
          h('td', [el.tangent.toFixed(2)]),
          h('td', [el.curveLength.toFixed(2)]),
          h('td', [formatStation(el.zhStation)]),
          h('td', [formatStation(el.hzStation)]),
          h('td', [badge(el.centralAngle > 0 ? '正常' : '异常', el.centralAngle > 0 ? 'ok' : 'bad')]),
        ]),
      );
      resultCard.append(h('div', { className: 'table-wrap' }, [
        h('table', { className: 'data-table' }, [
          h('thead', {}, [h('tr', {}, [
            h('th', {}, ['交点']), h('th', {}, ['R']), h('th', {}, ['缓和长']),
            h('th', {}, ['偏角']), h('th', {}, ['切线长 T']), h('th', {}, ['曲线长 L']),
            h('th', {}, ['ZH 桩号']), h('th', {}, ['HZ 桩号']), h('th', {}, ['状态']),
          ])]),
          h('tbody', {}, rows),
        ]),
      ]));
    } catch (err) {
      resultCard.append(h('div', { className: 'alert alert-error' }, [
        `解算失败: ${err instanceof Error ? err.message : String(err)}`,
      ]));
    }
  }

  function stat(lbl: string, num: string): HTMLElement {
    return h('div', { className: 'stat' }, [h('div', { className: 'num' }, [num]), h('div', { className: 'lbl' }, [lbl])]);
  }

  render();
}
