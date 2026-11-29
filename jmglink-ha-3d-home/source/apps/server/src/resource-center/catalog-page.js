import {classifyResource, matchesResource, resourceFilterOptions} from '../../../../packages/schema/src/resource-classification.js';
import {readCatalogPages, withControlEntries} from '../../../../packages/schema/src/catalog-pages.js';

export function registerCatalogPage(app, store) {
  const index = new Map();
  async function build(type) {
    const signal = AbortSignal.timeout(90000);
    const read = offset => store.request('/v1/resources?' + new URLSearchParams({type, offset}));
    let rows = await readCatalogPages(read, signal);
    if (type === 'device-control') {
      rows = await withControlEntries(rows, async row => {
        const {resource, version} = row.manifest;
        return (await store.previewPackage({resource, version, manifestSha256:row.manifestSha256})).entry;
      }, signal, new Map());
    }
    return rows.map(row => ({row, facts:classifyResource(row, type)}));
  }
  app.get('/api/resource-center/catalog-page', async (req, reply) => {
    const {type, q='', sort, offset='0', limit:requestedLimit='12', ...filters} = req.query;
    const start = Number(offset);
    const limit = Number(requestedLimit);
    if (!['model','device-project','device-control','motion','sidebar-widget'].includes(type) ||
        !Number.isSafeInteger(limit) || limit < 1 ||
        !Number.isSafeInteger(start) || start < 0 || q.length > 200) return reply.code(400).send({error:'分页参数无效'});
    const scope = JSON.stringify([store.origin, store.status().user?.username, type]);
    let cached = index.get(type);
    if (!cached || cached.scope !== scope || cached.until < Date.now()) {
      cached = {scope, until:Date.now()+60000, rows:build(type)};
      index.set(type, cached);
    }
    let records;
    try { records = await cached.rows; }
    catch (error) { if(index.get(type) === cached) index.delete(type); throw error; }
    const matches = records.filter(record => matchesResource(record.facts, filters, q));
    if(sort==='name') matches.sort((a,b)=>a.row.manifest.name.localeCompare(b.row.manifest.name,'zh-CN'));

    return {items:matches.slice(start,start+limit).map(record=>record.row), total:matches.length,
      options:resourceFilterOptions(records.map(record=>record.facts), filters)};
  });
}
