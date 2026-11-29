import './catalog-pager.css';
import {a as React} from '../../vendor/react.js';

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
  const pages = Math.ceil(total / size);
  if (!pages) return null;
  const page = Math.floor(offset / size) + 1;
  return <nav className="rd-pager" aria-label="资源分页">
    <div className="rd-page-links">
      <button type="button" disabled={disabled || page === 1} onClick={() => onChange(offset - size)}>上一页</button>
      <span aria-live="polite">第 {page} / {pages} 页 · 共 {total} 项</span>
      <button type="button" disabled={disabled || page === pages} onClick={() => onChange(offset + size)}>下一页</button>
    </div>
    <PageSizeInput key={size} size={size} disabled={disabled} onApply={onSizeChange}/>
  </nav>;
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
