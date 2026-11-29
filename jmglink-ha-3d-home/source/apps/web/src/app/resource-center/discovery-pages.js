export * from '../../../../../packages/schema/src/catalog-pages.js';

// The upstream directory may cap a single response. Complete the requested page
// before advancing the visible offset so a large page size cannot skip entries.
export async function readResourceWindow(read, offset, size) {
  const items = [];
  let cursor = offset;
  while (items.length < size) {
    const page = await read(cursor, Math.min(24, size - items.length));
    items.push(...page.items);
    if (items.length >= size || page.nextOffset == null) return {...page, items};
    if (!page.items.length || page.nextOffset !== cursor + page.items.length)
      throw Error('在线目录分页异常，请刷新后重试。');
    cursor = page.nextOffset;
  }
}
