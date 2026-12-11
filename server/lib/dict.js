/**
 * 中文名字典：把「搜中文名」翻译成 id 条件
 *
 * 房源表里存的是 district/type/owner_id 的 id（center / pineapple / gary），
 * 而用户搜索框里敲的是「水母田」「菠萝屋」「珊迪」。
 * 分页之后筛选下推到 SQL，就必须有这份 id ↔ 中文名对照；内容与 src/data/seed.js 保持一致。
 */

export const DISTRICTS = [
  { id: 'center', name: '比奇堡市中心' },
  { id: 'rock', name: '岩石区' },
  { id: 'jelly', name: '水母田' },
  { id: 'kelp', name: '海带森林' },
  { id: 'sand', name: '沙地平原' },
  { id: 'ship', name: '沉船区' }
]

export const HOUSE_TYPES = [
  { id: 'pineapple', name: '菠萝屋' },
  { id: 'rock', name: '岩石屋' },
  { id: 'moai', name: '石像屋' },
  { id: 'dome', name: '圆顶树屋' },
  { id: 'anchor', name: '船锚屋' }
]

export const CHARS = [
  { id: 'spongebob', name: '海绵宝宝' },
  { id: 'patrick', name: '派大星' },
  { id: 'squidward', name: '章鱼哥' },
  { id: 'sandy', name: '珊迪' },
  { id: 'krabs', name: '蟹老板' },
  { id: 'gary', name: '小蜗' },
  { id: 'plankton', name: '痞老板' }
]

/** 名字里包含关键词的 id 列表（大小写不敏感，任意匹配） */
export const idsMatching = (list, kw) => {
  const k = String(kw || '').trim().toLowerCase()
  if (!k) return []
  return list.filter((x) => x.name.toLowerCase().includes(k)).map((x) => x.id)
}
