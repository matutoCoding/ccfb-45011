/** 极简 DOM 构建辅助: 函数式创建元素, 避免引入框架 */

type AttrValue = string | number | boolean | undefined | EventListener;
type Attrs = Record<string, AttrValue>;
type Child = Node | string;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  children?: Child[],
): HTMLElementTagNameMap[K];
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs,
  children?: Child[],
): HTMLElementTagNameMap[K];
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  arg2?: Attrs | Child[],
  arg3?: Child[],
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  let attrs: Attrs = {};
  let children: Child[] = [];

  if (Array.isArray(arg2)) {
    // 两参形式: h(tag, children)
    children = arg2;
  } else if (arg2) {
    attrs = arg2;
    children = arg3 ?? [];
  }

  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null) continue;
    if (key.startsWith('on') && typeof val === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), val as EventListener);
    } else if (key === 'className') {
      el.className = String(val);
    } else if (key === 'innerHTML') {
      el.innerHTML = String(val);
    } else if (key === 'style' && typeof val === 'object') {
      Object.assign(el.style, val);
    } else if (key === 'value' && (el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) {
      (el as HTMLInputElement).value = String(val);
    } else if (key === 'disabled' && val === true) {
      (el as HTMLInputElement).disabled = true;
    } else if (key === 'selected' && val === true && el instanceof HTMLOptionElement) {
      el.selected = true;
    } else {
      el.setAttribute(key, String(val));
    }
  }
  for (const child of children) {
    el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

export function clear(el: HTMLElement): void {
  el.replaceChildren();
}

export function table(headers: string[], rows: (string | number | Node)[][], opts: { className?: string } = {}): HTMLTableElement {
  const thead = h('thead', [
    h('tr', headers.map((x) => h('th', [x]))),
  ]);
  const tbody = h(
    'tbody',
    rows.map((row) =>
      h(
        'tr',
        row.map((cell) =>
          h('td', [typeof cell === 'string' || typeof cell === 'number' ? document.createTextNode(String(cell)) : cell]),
        ),
      ),
    ),
  );
  return h('table', { className: opts.className ?? 'data-table' }, [thead, tbody]);
}

export function badge(text: string, variant: 'ok' | 'bad' | 'warn' | 'info'): HTMLSpanElement {
  return h('span', { className: `badge badge-${variant}` }, [text]);
}
