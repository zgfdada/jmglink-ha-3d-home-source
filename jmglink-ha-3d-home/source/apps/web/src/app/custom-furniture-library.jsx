import { a as React } from "../vendor/react.js";
import { r as getReactDom } from "../vendor/three.js";
import ModelPreview from "./device-development-center/model-preview.jsx";

import { furnitureCatalog, searchFurniture } from "../domain/furniture-search.js";

const ReactDom = getReactDom();
const formatSize = value => Number.isFinite(Number(value)) ? Number(Number(value).toFixed(3)) : "—";

export function FurnitureLibrary({ models, kinds, definitions, Icon, selectedKey, onSelect }) {
  const [query, setQuery] = React.useState("");
  const [previewModel, setPreviewModel] = React.useState(null);
  const entries = React.useMemo(() => furnitureCatalog(kinds, definitions, models), [kinds, definitions, models]);
  const matches = React.useMemo(() => searchFurniture(entries, query), [entries, query]);
  return (
    <>
      <label className="furniture-library-search">
        <span>搜索家具</span>
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="搜索名称或关键词，如沙发、柜子" />
        <small>{matches.length} 个样式</small>
      </label>
      {!matches.length && <p className="furniture-library-empty">没有匹配的家具，试试其他关键词。</p>}
      {matches.map(entry => entry.model ? (
        <article className={`custom-furniture-model-card${selectedKey === entry.key ? " active" : ""}`} key={entry.key}>
          <button className="custom-furniture-thumbnail" onClick={() => setPreviewModel(entry.model)} title={`放大查看 ${entry.name}`}>
            <ModelPreview model={entry.model} compact />
            <span>放大查看</span>
          </button>
          <button className="custom-furniture-select" onClick={() => onSelect(entry.key)} aria-pressed={selectedKey === entry.key}>
            <strong>{entry.name}</strong>
            <small>{formatSize(entry.dimensions?.width)} × {formatSize(entry.dimensions?.depth)} m</small>
          </button>
        </article>
      ) : (
        <button key={entry.key} className={selectedKey === entry.key ? "active" : ""}
          onClick={() => onSelect(entry.key)} aria-pressed={selectedKey === entry.key}>
          <Icon kind={entry.kind} />
          <span><strong>{entry.name}</strong><small>{entry.dimensions.width} × {entry.dimensions.depth} m</small></span>
        </button>
      ))}
      {previewModel &&
        typeof document !== "undefined" &&
        ReactDom.createPortal(
          <aside
            className="custom-furniture-preview-panel"
            aria-label={`${previewModel.name} 模型预览`}
          >
            <header>
              <div>
                <small>家具模型</small>
                <strong>{previewModel.name}</strong>
                <span>左键旋转 · 滚轮缩放 · 右键平移 · 双击复位</span>
              </div>
              <button
                onClick={() => setPreviewModel(null)}
                aria-label="关闭模型预览"
              >
                ×
              </button>
            </header>
            <ModelPreview model={previewModel} />
          </aside>,
          document.body,
        )}
    </>
  );
}
