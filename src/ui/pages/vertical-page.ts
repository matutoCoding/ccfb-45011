/** 纵断面页: 变坡点(PVI)桩号/高程/竖曲线半径编辑, 竖曲线要素与凸凹标识 */
import { h, clear, badge } from '../dom';
import { store } from '../../store';
import { persistAll } from '../app-context';
import { VerticalAlignmentModel } from '../../core/vertical';
import { HorizontalAlignmentModel } from '../../core/horizontal';
import { uid, formatStation } from '../../core/math-utils';
import type { VerticalPVI } from '../../types';

export function renderVerticalPage(root: HTMLElement): void {
  clear(root);
  const s = store.getState();
  root.append(
    h('h1', { className: 'page-title' }, ['纵断面']),
    h('p', { className: 'page-sub' }, ['录入变坡点桩号、设计高程与竖曲线半径; 系统自动计算坡度代数差、竖曲线长度并判定凸形/凹形。']),
  );
  if (!s.project) {
    root.append(h('div', { className: 'alert alert-warn' }, ['请先创建或打开项目。']));
    return;
  }

  const card = h('div', { className: 'card' });
  card.append(h('h3', {}, [`变坡点表 (${s.verticalPVIs.length})`]));
  const tableWrap = h('div', { className: 'table-wrap' });
  card.append(tableWrap);
  card.append(h('div', { className: 'btn-row' }, [
    h('button', { className: 'btn', onClick: () => addPVI() }, ['添加变坡点']),
    h('button', { className: 'btn secondary', onClick: () => void persistAll().then(() => render()) }, ['保存纵断面']),
  ]));
  root.append(card);

  const resultCard = h('div', { className: 'card' });
  root.append(resultCard);

  function render(): void {
    renderTable();
    renderResult();
  }

  function numInput(val: number, on: (v: number) => void): HTMLInputElement {
    const inp = h('input', { type: 'number', value: val, step: 'any' }) as HTMLInputElement;
    inp.addEventListener('input', () => {
      const v = parseFloat(inp.value);
      if (!Number.isNaN(v)) on(v);
    });
    return inp;
  }

  function renderTable(): void {
    clear(tableWrap);
    const head = h('thead', {}, [h('tr', {}, [
      h('th', {}, ['变坡点']), h('th', {}, ['桩号 (m)']), h('th', {}, ['高程 (m)']),
      h('th', {}, ['竖曲线半径 (m)']), h('th', {}, ['操作']),
    ])]);
    const body = h('tbody', {});
    s.verticalPVIs.forEach((pvi, idx) => {
      const upd = (patch: Partial<VerticalPVI>) => {
        const next = [...store.getState().verticalPVIs];
        next[idx] = { ...next[idx], ...patch };
        store.set({ verticalPVIs: next });
        renderResult();
      };
      body.append(h('tr', {}, [
        h('td', [pvi.name]),
        h('td', [numInput(pvi.station, (station) => upd({ station }))]),
        h('td', [numInput(pvi.elevation, (elevation) => upd({ elevation }))]),
        h('td', [numInput(pvi.radius, (radius) => upd({ radius }))]),
        h('td', [h('button', {
          className: 'btn small danger',
          onClick: () => {
            store.set({ verticalPVIs: store.getState().verticalPVIs.filter((_, i) => i !== idx) });
            render();
          },
        }, ['删除'])]),
      ]));
    });
    tableWrap.append(h('table', { className: 'data-table' }, [head, body]));
  }

  function addPVI(): void {
    const list = store.getState().verticalPVIs;
    const n = list.length;
    const last = list[n - 1];
    const pvi: VerticalPVI = {
      id: uid('pvi'),
      name: `BP${n}`,
      station: last ? last.station + 1500 : 0,
      elevation: last ? last.elevation : 600,
      radius: n === 0 || n === list.length ? 0 : 10000,
    };
    store.set({ verticalPVIs: [...list, pvi] });
    render();
  }

  function renderResult(): void {
    clear(resultCard);
    const pvis = store.getState().verticalPVIs;
    if (pvis.length < 2) {
      resultCard.append(h('p', { className: 'muted' }, ['至少需要 2 个变坡点。']));
      return;
    }
    try {
      const total = store.getState().horizontalPIs.length >= 2
        ? new HorizontalAlignmentModel(store.getState().horizontalPIs, store.getState().project!.designSpeed, 0).data.totalLength
        : pvis[pvis.length - 1].station;
      const model = new VerticalAlignmentModel(pvis, total);
      const crest = model.data.elements.filter((e) => e.isCrest).length;
      const sag = model.data.elements.length - crest;
      resultCard.append(
        h('h3', {}, ['竖曲线要素']),
        h('div', { className: 'stat-grid' }, [
          stat('竖曲线总数', String(model.data.elements.length)),
          stat('凸形', String(crest), 'bad'),
          stat('凹形', String(sag), 'ok'),
        ]),
      );
      const rows = model.data.elements.map((el) =>
        h('tr', {}, [
          h('td', [pvis[el.pviIndex].name]),
          h('td', [formatStation(pvis[el.pviIndex].station)]),
          h('td', [String(el.radius)]),
          h('td', [`${(el.gradeIn * 100).toFixed(2)}%`]),
          h('td', [`${(el.gradeOut * 100).toFixed(2)}%`]),
          h('td', [el.length.toFixed(1)]),
          h('td', [el.tangent.toFixed(1)]),
          h('td', [badge(el.isCrest ? '凸形' : '凹形', el.isCrest ? 'warn' : 'info')]),
          h('td', [formatStation(el.startStation)]),
          h('td', [formatStation(el.endStation)]),
        ]),
      );
      resultCard.append(h('div', { className: 'table-wrap' }, [
        h('table', { className: 'data-table' }, [
          h('thead', {}, [h('tr', {}, [
            h('th', {}, ['变坡点']), h('th', {}, ['桩号']), h('th', {}, ['R']),
            h('th', {}, ['前坡 i1']), h('th', {}, ['后坡 i2']), h('th', {}, ['曲线长 L']),
            h('th', {}, ['切线 T']), h('th', {}, ['类型']), h('th', {}, ['起点']), h('th', {}, ['终点']),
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

  function stat(lbl: string, num: string, cls = ''): HTMLElement {
    return h('div', { className: `stat ${cls}` }, [
      h('div', { className: 'num' }, [num]),
      h('div', { className: 'lbl' }, [lbl]),
    ]);
  }

  render();
}
