<script setup>
/** 首页 · 找房：Hero + 权益条 + 多维筛选 + 服务端分页房源列表 */
import { reactive, ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SvgIcon from '@/components/SvgIcon.vue'
import HouseCard from '@/components/HouseCard.vue'
import EmptyState from '@/components/EmptyState.vue'
import { Api } from '@/api/index.js'
import { DISTRICTS, HOUSE_TYPES, TAGS } from '@/data/seed.js'

const route = useRoute()
const router = useRouter()

/** 每页 8 条：首屏只渲染 8 张卡，翻页再向后端要下一页 */
const PAGE_SIZE = 8

const f = reactive({
  q: '', district: '', type: '', rooms: '', maxPrice: 5000, sort: 'recommend', tag: ''
})

const items = ref([])          // 已加载的房源（翻页累加）
const total = ref(0)           // 后端符合条件的总数
const counts = reactive({ rent: 0, sale: 0 })
const featured = ref([])       // 大家都在看

const loading = ref(false)     // 首屏 / 换筛选时的整轮加载
const loadingMore = ref(false) // 加载下一页
const error = ref('')
const listRef = ref(null)

let seq = 0        // 竞态守卫：快速改筛选时，迟到的旧响应直接丢弃
let timer = null   // 筛选防抖
let alive = true

watch(() => route.query.q, (v) => { f.q = v || '' }, { immediate: true })

const QUICK = [
  { label: '菠萝屋', type: 'pineapple' },
  { label: '市中心', district: 'center' },
  { label: '水母田', district: 'jelly' },
  { label: '可短租', tag: '可短租' },
  { label: '1500 以下', max: 1500 }
]

const SORTS = [
  { v: 'recommend', t: '综合推荐' },
  { v: 'priceAsc', t: '价格从低到高' },
  { v: 'priceDesc', t: '价格从高到低' },
  { v: 'areaDesc', t: '面积最大' },
  { v: 'newest', t: '最新上架' },
  { v: 'rating', t: '评分最高' }
]

/** 当前筛选 → 后端查询参数（筛选、排序、分页全由服务端做） */
function queryOf(offset) {
  const q = { trade: 'rent', notStatus: 'pending', limit: PAGE_SIZE, offset, sort: f.sort }
  if (f.q.trim()) q.q = f.q.trim()
  if (f.district) q.district = f.district
  if (f.type) q.type = f.type
  if (f.rooms) q.rooms = f.rooms
  if (f.tag) q.tag = f.tag
  if (f.maxPrice) q.maxPrice = f.maxPrice
  return q
}

async function fetchList({ append = false } = {}) {
  const mine = ++seq
  if (append) loadingMore.value = true
  else { loading.value = true; error.value = '' }
  try {
    const res = await Api.houses.page(queryOf(append ? items.value.length : 0))
    if (!alive || mine !== seq) return
    const rows = Array.isArray(res.data) ? res.data : []
    items.value = append ? [...items.value, ...rows] : rows
    total.value = Number(res.total || 0)
  } catch (e) {
    if (!alive || mine !== seq) return
    error.value = e.message
    if (!append) { items.value = []; total.value = 0 }
  } finally {
    if (alive && mine === seq) { loading.value = false; loadingMore.value = false }
  }
}

/** 改筛选时防抖 220ms：输入关键字不至于每敲一个字打一次接口 */
let mute = false // 手动触发（点「找房」/快捷标签）时，别让 watch 再补一刀重复请求
function scheduleFetch() {
  if (mute) { mute = false; return }
  clearTimeout(timer)
  timer = setTimeout(() => fetchList(), 220)
}
watch(f, scheduleFetch)

const hasMore = computed(() => items.value.length < total.value)

function loadMore() {
  if (loadingMore.value || !hasMore.value) return
  fetchList({ append: true })
}

function applySearch() {
  // watch 的回调在同一批 microtask 里跑（早于 setTimeout），所以这里先静音、下一轮再放开
  mute = true
  setTimeout(() => { mute = false }, 0)
  clearTimeout(timer)
  fetchList()
  listRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function quick(it) {
  f.type = it.type || ''
  f.district = it.district || ''
  f.tag = it.tag || ''
  f.maxPrice = it.max || 5000
  applySearch()
}

function reset() {
  Object.assign(f, { q: '', district: '', type: '', rooms: '', maxPrice: 5000, sort: 'recommend', tag: '' })
}

async function loadCounts() {
  try {
    const c = await Api.houses.counts()
    counts.rent = Number(c?.rent || 0)
    counts.sale = Number(c?.sale || 0)
  } catch (e) { /* 顶部数字是装饰性的，失败就留空 */ }
}

async function loadFeatured() {
  try {
    const res = await Api.houses.page({ featured: 1, limit: 4, sort: 'rating' })
    featured.value = Array.isArray(res.data) ? res.data : []
  } catch (e) { featured.value = [] }
}

onMounted(() => {
  fetchList()
  loadCounts()
  loadFeatured()
})
onBeforeUnmount(() => { alive = false; clearTimeout(timer) })

const PERKS = [
  { e: '🏠', b: '真房源核验', d: '每套房源都经比奇堡房产局备案' },
  { e: '💰', b: '免中介费', d: '房东直租房源零佣金' },
  { e: '📝', b: '电子签约', d: '线上签约，合同云端留存' },
  { e: '🛡️', b: '资金保障', d: '押金平台托管，退租无忧' }
]
</script>

<template>
  <div>
    <!-- Hero -->
    <section class="hero">
      <div class="hero__text">
        <span class="hero__badge">🐌 比奇堡第 1 租房平台</span>
        <h1 class="hero__title">在比奇堡，找一间<br /><span class="hl">会发光的房子</span></h1>
        <p class="hero__sub">
          从菠萝屋到贝壳别墅，{{ counts.rent }} 套海底好房等你来挑。
          按街区、房型、预算自由筛选，电子签约、押金托管一步到位。
        </p>

        <div class="searchbar">
          <div class="searchbar__field">
            <SvgIcon name="ic-search" cls="ic" />
            <input v-model="f.q" type="text" placeholder="试试「菠萝屋」「水母田」「珊迪」" @keyup.enter="applySearch" />
          </div>
          <button class="btn btn--primary" @click="applySearch">找房</button>
        </div>

        <div class="chips">
          <button v-for="q in QUICK" :key="q.label" class="chip" @click="quick(q)">{{ q.label }}</button>
        </div>

        <div style="margin-top:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--ink3)">
          想直接买下来？
          <button class="chip" style="margin:0" @click="router.push('/sale')">
            🏷️ 二手房专区 · {{ counts.sale }} 套在售 →
          </button>
        </div>
      </div>

      <div class="hero__art">
        <div class="float">
          <img class="hero__photo" src="/houses/pineapple.jpg" alt="菠萝屋" />
        </div>
        <span class="hero__tag tag-a">🏖️ 海景阳台</span>
        <span class="hero__tag tag-b">🐌 小蜗推荐</span>
      </div>
    </section>

    <!-- 权益 -->
    <div class="perk">
      <div v-for="p in PERKS" :key="p.b" class="perk__item">
        <span>{{ p.e }}</span>
        <b>{{ p.b }}</b>
        <i>{{ p.d }}</i>
      </div>
    </div>

    <!-- 筛选 -->
    <div ref="listRef" class="sec-head">
      <h2>为你挑房</h2>
      <span class="sec-head__more">共 <b>{{ total }}</b> 套符合条件</span>
    </div>

    <div class="filters">
      <div class="filters__group">
        <span class="filters__label">街区</span>
        <select v-model="f.district">
          <option value="">全部</option>
          <option v-for="d in DISTRICTS" :key="d.id" :value="d.id">{{ d.name }}</option>
        </select>
      </div>
      <div class="filters__group">
        <span class="filters__label">房型</span>
        <select v-model="f.type">
          <option value="">全部</option>
          <option v-for="t in HOUSE_TYPES" :key="t.id" :value="t.id">{{ t.name }}</option>
        </select>
      </div>
      <div class="filters__group">
        <span class="filters__label">居室</span>
        <select v-model="f.rooms">
          <option value="">不限</option>
          <option value="1">1 室及以上</option>
          <option value="2">2 室及以上</option>
          <option value="3">3 室及以上</option>
          <option value="4">4 室及以上</option>
        </select>
      </div>
      <div class="filters__group range">
        <span class="filters__label">月租上限</span>
        <input v-model.number="f.maxPrice" type="number" min="500" max="8000" step="100" />
        <span class="filters__label">元</span>
      </div>
      <div class="filters__group">
        <span class="filters__label">标签</span>
        <select v-model="f.tag">
          <option value="">不限</option>
          <option v-for="t in TAGS" :key="t" :value="t">{{ t }}</option>
        </select>
      </div>
      <button class="btn btn--ghost" style="margin-left:auto" @click="reset">重置筛选</button>
    </div>

    <div class="result-bar">
      <b>找到 <em>{{ total }}</em> 套房源</b>
      <div class="sortbar">
        <button
          v-for="s in SORTS"
          :key="s.v"
          class="chip"
          :class="{ 'is-on': f.sort === s.v }"
          @click="f.sort = s.v"
        >{{ s.t }}</button>
      </div>
    </div>

    <!-- 列表：首屏只渲染第一页，翻页再向后端要 -->
    <div v-if="loading" class="grid" data-role="house-list" aria-busy="true">
      <div v-for="n in 4" :key="'sk' + n" class="sk-card">
        <div class="sk-card__art"></div>
        <div class="sk-card__line" style="width:62%"></div>
        <div class="sk-card__line" style="width:38%"></div>
      </div>
    </div>
    <div v-else-if="items.length" class="grid" data-role="house-list">
      <HouseCard v-for="h in items" :key="h.id" :house="h" />
    </div>
    <EmptyState
      v-else-if="error"
      title="房源加载失败"
      :desc="error"
      icon="h-dome"
    >
      <button class="btn btn--ghost" @click="fetchList()">重新加载</button>
    </EmptyState>
    <EmptyState
      v-else
      title="没有找到符合条件的房源"
      desc="试试放宽价格上限，或换一个街区看看。"
      icon="h-dome"
    >
      <button class="btn btn--ghost" @click="reset">重置筛选条件</button>
    </EmptyState>

    <div v-if="hasMore" style="text-align:center;margin-top:20px">
      <button class="btn btn--ghost" :disabled="loadingMore" @click="loadMore">
        {{ loadingMore ? '正在加载…' : `加载更多房源（剩余 ${total - items.length} 套）` }}
      </button>
    </div>

    <div class="sec-head">
      <h2>大家都在看</h2>
      <span class="sec-head__more" @click="router.push('/map')" style="cursor:pointer">去地图找房 →</span>
    </div>
    <div class="grid" data-role="featured">
      <HouseCard v-for="h in featured" :key="h.id" :house="h" />
    </div>
  </div>
</template>

<style scoped>
/* 首屏骨架：占位尺寸与真实卡片一致，避免加载完成时页面跳动 */
.sk-card {
  background: var(--cream);
  border: 1px solid var(--line);
  border-radius: var(--r-lg);
  box-shadow: var(--sh-sm);
  padding: 12px;
}
.sk-card__art {
  height: 168px;
  border-radius: var(--r-md, 12px);
  background: linear-gradient(100deg, var(--line) 30%, #ffffff88 50%, var(--line) 70%);
  background-size: 300% 100%;
  animation: sk-shine 1.1s linear infinite;
}
.sk-card__line {
  height: 12px;
  margin-top: 12px;
  border-radius: 6px;
  background: var(--line);
}
@keyframes sk-shine {
  from { background-position: 150% 0; }
  to { background-position: -50% 0; }
}
@media (prefers-reduced-motion: reduce) {
  .sk-card__art { animation: none; }
}
</style>
