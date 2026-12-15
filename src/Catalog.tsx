import { memo, useMemo, useRef, useState } from "react"
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from "lucide-react"
import type { Entry } from "./model"
import { Empty, Picture } from "./ui"

const groups = [
  { key: "zo", label: "属性", options: ["火", "水", "土", "风", "光", "暗"] },
  {
    key: "bu",
    label: "武器种",
    options: ["剑", "短剑", "枪", "斧", "杖", "铳", "格斗", "弓", "乐器", "刀"],
  },
  { key: "get", label: "召唤石", options: ["普通", "贵族或季限"] },
] as const
const kinds = [
  { id: -1, label: "全部" },
  { id: 0, label: "武器" },
  { id: 1, label: "召唤石" },
  { id: 2, label: "自定义" },
]
const initial = { kind: -1, query: "", zo: [] as number[], bu: [] as number[], get: [] as number[] }
type Filters = typeof initial
const pageSize = 48

function filterItems(items: Entry[], filter: Filters) {
  const query = filter.query.normalize("NFKC").trim().toLowerCase()
  return items.filter((item) => {
    if (filter.kind !== -1 && filter.kind !== item.dtype) return false
    if (query && !`${item.name} ${item.id}`.normalize("NFKC").toLowerCase().includes(query)) return false
    return groups.every(
      ({ key }) => !filter[key].length || filter[key].includes(item.details[key] || -1),
    )
  })
}

const Tile = memo(function Tile({
  item,
  count,
  onChoose,
  disabled,
  unique,
}: {
  item: Entry
  count: number
  onChoose: (id: string) => void
  disabled: boolean
  unique: boolean
}) {
  return (
    <button
      type="button"
      title={item.name}
      className={`tile kind-${item.dtype} ${count ? "chosen" : ""}`}
      aria-label={`${item.name}，${item.score} 分${count ? "，已选 " + count + " 件" : ""}`}
      aria-pressed={unique ? !!count : undefined}
      onClick={() => onChoose(item.id)}
      disabled={disabled}
    >
      <span className="picture">
        <Picture item={item} />
        {count > 0 && <span className="picked-count">{unique ? "✓" : "×" + count}</span>}
      </span>
      <span className="tile-name">{item.name}</span>
      <span className="tile-score">{item.score} 分</span>
    </button>
  )
})

export function Catalog({
  items,
  counts,
  onChoose,
  disabled,
  unique = false,
}: {
  items: Entry[]
  counts: Map<string, number>
  onChoose: (id: string) => void
  disabled: boolean
  unique?: boolean
}) {
  const [filter, setFilter] = useState(initial)
  const [expanded, setExpanded] = useState(false)
  const [page, setPage] = useState(0)
  const results = useRef<HTMLDivElement>(null)
  const list = useMemo(() => filterItems(items, filter), [items, filter])
  const pages = Math.ceil(list.length / pageSize)
  const filters = groups.reduce((n, g) => n + filter[g.key].length, 0)
  function change(patch: Partial<Filters>) {
    setFilter((prev) => ({ ...prev, ...patch }))
    setPage(0)
  }
  function go(n: number) {
    setPage(n)
    results.current?.scrollIntoView({ block: "start" })
  }

  return (
    <section className="panel catalog">
      <div className="panel-top">
        <h2>道具图鉴</h2>
        <button
          className="text-action reset"
          onClick={() => change(initial)}
          disabled={filter.kind === -1 && !filter.query && !filters}
        >
          <RotateCcw />
          重置筛选
        </button>
      </div>
      <div className="search-line">
        <div className="control">
          <Search />
          <input
            type="search"
            aria-label="搜索道具"
            placeholder="搜索名称或编号"
            value={filter.query}
            onChange={(e) => change({ query: e.target.value })}
          />
        </div>
        {filter.kind !== 2 && (
          <button
            className="secondary filters-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <SlidersHorizontal />
            筛选{filters ? " (" + filters + ")" : ""}
            <ChevronDown />
          </button>
        )}
      </div>
      <div className="segments kinds" role="group" aria-label="道具种类">
        {kinds.map((kind) => (
          <button
            key={kind.id}
            aria-pressed={filter.kind === kind.id}
            onClick={() =>
              change({ kind: kind.id, bu: [], get: [], zo: kind.id === 2 ? [] : filter.zo })
            }
          >
            {kind.label}
          </button>
        ))}
      </div>
      {filter.kind !== 2 && (
        <div className={`filters ${expanded ? "expanded" : ""}`}>
          {groups
            .filter((g) => g.key === "zo" || (g.key === "bu" ? filter.kind !== 1 : filter.kind !== 0))
            .map((g) => (
              <fieldset key={g.key}>
                <legend>{g.label}</legend>
                <div>
                  {g.options.map((label, index) => {
                    const n = index + 1,
                      values = filter[g.key],
                      checked = values.includes(n)
                    return (
                      <label key={n} className={g.key + n}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            change({
                              [g.key]: checked ? values.filter((x) => x !== n) : [...values, n],
                              ...(g.key === "bu" ? { get: [] } : g.key === "get" ? { bu: [] } : {}),
                            })
                          }
                        />
                        <span>{label}</span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>
            ))}
        </div>
      )}
      <div ref={results} className="results-head">
        <span aria-live="polite">共 {list.length} 件</span>
        <span>{disabled ? "仅供查看" : unique ? "点击选中或移除" : "可重复选择"}</span>
      </div>
      {list.length > 0 ? (
        <div className="tiles">
          {list.slice(page * pageSize, (page + 1) * pageSize).map((item) => (
            <Tile
              key={item.id}
              item={item}
              count={counts.get(item.id) || 0}
              onChoose={onChoose}
              disabled={disabled}
              unique={unique}
            />
          ))}
        </div>
      ) : items.length ? (
        <Empty title="没有匹配的道具">
          <button className="text-action" onClick={() => change(initial)}>
            重置筛选
          </button>
        </Empty>
      ) : (
        <Empty title="图鉴里还没有道具">
          <p>{unique ? "请先在图鉴管理中同步道具。" : "请稍后再试，或联系管理员。"}</p>
        </Empty>
      )}
      {pages > 1 && (
        <div className="pagination">
          <button
            className="icon-button"
            aria-label="上一页"
            disabled={page <= 0}
            onClick={() => go(page - 1)}
          >
            <ChevronLeft />
          </button>
          <select aria-label="跳转到页" value={page} onChange={(e) => go(Number(e.target.value))}>
            {Array.from({ length: pages }, (_, i) => (
              <option key={i} value={i}>
                第 {i + 1} 页
              </option>
            ))}
          </select>
          <span>共 {pages} 页</span>
          <button
            className="icon-button"
            aria-label="下一页"
            disabled={page >= pages - 1}
            onClick={() => go(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </section>
  )
}
