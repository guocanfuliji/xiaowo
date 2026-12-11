/**
 * 全局 store 的统一出口（barrel）
 *
 * 原来这里是 700 行「什么都有」的大文件，2026-12 按业务域拆开：
 *   state.js      状态本体 + 本地持久化
 *   derived.js    派生只读数据（computed）
 *   utils.js      toast / money / 乐观同步 push
 *   bootstrap.js  启动拉取全量快照（不含房源）
 *   catalog.js    房源目录：按需加载 + 缓存合并
 *   houses.js     房源（发布/上下架/删除/浏览量）
 *   favorites.js  收藏 / 对比
 *   sale.js       售房 · 购房意向
 *   rental.js     预约 / 租约 / 账单
 *   social.js     评价 / 动态 / 消息 / 好友
 *   auction.js    法拍房
 *   decor.js      装修
 *   user.js       身份 / 头像 / 资料 / 重置
 *
 * 视图层仍然从 '@/stores/app.js' 统一导入，拆分对页面零侵入。
 */
export * from './utils.js'
export * from './state.js'
export * from './derived.js'
export * from './bootstrap.js'
export * from './catalog.js'
export * from './houses.js'
export * from './favorites.js'
export * from './sale.js'
export * from './rental.js'
export * from './social.js'
export * from './auction.js'
export * from './decor.js'
export * from './user.js'

// 兼容旧导入：视图里习惯从 store 直接取角色/头像/装修主题常量
export { CHARS, charOf, AVATARS, DECOR_THEMES } from '@/data/seed.js'
