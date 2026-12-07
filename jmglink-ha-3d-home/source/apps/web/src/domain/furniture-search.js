const aliases = {
  sofa: '沙发 座椅 客厅 sofa couch', bed: '床 卧室 双人床 bed',
  dining_table: '餐桌 桌子 餐厅 table', desk: '书桌 桌子 办公桌 desk',
  cabinet: '柜体 柜子 储物柜 衣柜 cabinet', kitchen_island: '岛台 中岛 厨房 island',
  coffee_table: '茶几 桌子 客厅 table', side_table: '边几 桌子 table',
  vanity_mirror_cabinet: '洗漱台 镜柜 浴室柜 洗手台 柜子 vanity',
  shower_enclosure: '淋浴房 浴室 玻璃 shower', shower_fixture: '喷淋器 花洒 浴室 shower',
  toilet: '马桶 卫生间 toilet', gas_stove: '燃气灶 灶台 厨房 stove',
};
const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().trim();
export function furnitureCatalog(kinds, definitions, models) {
  return [
    ...kinds.map(kind => ({key: kind, kind, name: definitions[kind].label,
      dimensions: definitions[kind], keywords: aliases[kind] ?? kind})),
    ...models.map(model => ({key: `model:${model.id}`, name: model.name,
      dimensions: model.dimensions, model,
      keywords: [model.description, ...(Array.isArray(model.tags) ? model.tags : []), model.category].filter(Boolean).join(' ')})),
  ];
}
export function searchFurniture(entries, query = '') {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return entries.filter(entry => {
    const text = normalize(`${entry.name} ${entry.keywords}`);
    return words.every(word => text.includes(word));
  });
}
