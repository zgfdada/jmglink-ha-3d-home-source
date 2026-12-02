import './catalog-pager.css';
import {a as React} from '../../vendor/react.js';
import {bindCatalogWheel} from './catalog-wheel.js';

import {r as getReactDom} from '../../vendor/three.js';

const PagerHost = React.createContext(null);

export function CatalogViewport({children, wheelPaging=false}) {
  const [host, setHost] = React.useState(null);
  return <PagerHost.Provider value={host}><div className="rd-viewport" data-wheel-paging={wheelPaging || undefined}>
    {children}
    <div ref={setHost} className="rd-footer-host"/>
  </div></PagerHost.Provider>;
}

const validSize = value => Number.isSafeInteger(value) && value > 0;
const sessionPreferences = new Map();
const preferenceKey = (source, type) => `ha3d.catalog.pageSize.${source}.${type || 'all'}`;

export function readCatalogSize(source, type) {
  const key = preferenceKey(source, type);
  try {
    const value = Number(localStorage.getItem(key));
    if (validSize(value)) return value;
  } catch {}
  return sessionPreferences.get(key) ?? 6;
}

export function useCatalogSize(source, type) {
  const [, refresh] = React.useReducer(count => count + 1, 0);
  function changeSize(value) {
    if (!validSize(value)) return;
    const key = preferenceKey(source, type);
    sessionPreferences.set(key, value);
    try { localStorage.setItem(key, String(value)); } catch {}
    refresh();
  }
  return [readCatalogSize(source, type), changeSize];
}

export function LocalCatalogPage({resourceType, items, children}) {
  const [size, changeSize] = useCatalogSize('local', resourceType);
  const [start, setStart] = React.useState(0);
  const lastStart = Math.max(0, Math.ceil(items.length / size) - 1) * size;
  const offset = Math.min(start, lastStart);
  return <>
    {children(items.slice(offset, offset + size))}
    <CatalogPager offset={offset} total={items.length} size={size} onChange={setStart}
      onSizeChange={value => { changeSize(value); setStart(0); }}/>
  </>;
}

export default function CatalogPager({offset, total, size, disabled, onChange, onSizeChange}) {
  const host = React.useContext(PagerHost);
  const pages = Math.ceil(total / size);
  const latest = React.useRef(null), wheelTarget = React.useRef(null);
  React.useLayoutEffect(() => {
    latest.current = {offset,total,size,disabled,onChange};
    const target = wheelTarget.current;
    if (target && !disabled) {
      wheelTarget.current = null;
      if (target.offset === offset) {
        for (const area of target.scrollAreas) {
          if (area.isConnected) area.scrollTop = target.direction > 0 ? 0 : area.scrollHeight;
        }
      }
    }
  });
  React.useEffect(() => {
    const viewport = host?.parentElement;
    if (viewport?.dataset.wheelPaging) return bindCatalogWheel(viewport, () => latest.current, wheelTarget);
  }, [host]);

  const page = pages ? Math.floor(offset / size) + 1 : 0;
  const controls = <nav className="rd-pager rd-catalog-pager" aria-label="资源分页">
    <div className="rd-page-links">
      <button type="button" disabled={disabled || page <= 1} onClick={() => onChange(offset - size)}>上一页</button>
      <span aria-live="polite">第 {page} / {pages} 页 · 共 {total} 项</span>
      <button type="button" disabled={disabled || page === pages} onClick={() => onChange(offset + size)}>下一页</button>
      <form key={page} className="rd-page-jump" onSubmit={event => {
        event.preventDefault();
        const target = event.currentTarget.elements.page.valueAsNumber;
        if (Number.isInteger(target) && target >= 1 && target <= pages && target !== page) onChange((target - 1) * size);
      }}>
        <label>跳至 <input name="page" type="number" min="1" max={pages || 1} required defaultValue={page || ''} disabled={disabled || !pages}/></label>
        <button disabled={disabled || !pages}>跳转</button>
      </form>
    </div>
    <PageSizeInput key={size} size={size} disabled={disabled} onApply={onSizeChange}/>
  </nav>;
  return host ? getReactDom().createPortal(controls, host) : controls;
}

function PageSizeInput({size, disabled, onApply}) {
  const [draft, setDraft] = React.useState(String(size));
  function apply() {
    const value = Number(draft);
    if (!/^\d+$/.test(draft) || !validSize(value)) {
      setDraft(String(size));
      return;
    }
    setDraft(String(value));
    if (value !== size) onApply(value);
  }
  return <label className="rd-page-size">每页
    <input type="number" inputMode="numeric" min="1" step="1" aria-label="每页项数"
      disabled={disabled} value={draft} onChange={event => setDraft(event.target.value)}
      onBlur={apply} onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
      }}/> 项
  </label>;
}
