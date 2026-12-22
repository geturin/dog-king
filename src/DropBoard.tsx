import { useLayoutEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react"
import {
  elementOf,
  kindOf,
  matchesDrop,
  orderings,
  rankDrops,
  type Drop,
  type Ordering,
} from "./analytics"
import { dateText, detailPath, elements, itemTypes, type Archive } from "./model"
import { Avatar, Empty, Picture, Rank } from "./ui"

function DropDialog({ drop, archive, close }: { drop: Drop; archive?: Archive; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const { item, copies, points, recipients, records } = drop
  return (
    <dialog className="drop-dialog" ref={ref} onCancel={close} aria-labelledby="drop-title">
      <div className="dialog-head">
        <Picture item={item} />
        <div>
          <h2 id="drop-title">{item.name}</h2>
          <p>
            {kindOf(item)} · {item.element ? elementOf(item) + "属性 · " : ""}
            {item.score} 分 / 件 · {item.id}
          </p>
        </div>
        <button className="icon-button" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      <p className="drop-summary">
        {recipients} 人获得 {copies} 件 · 重复 {copies - recipients} 件 · 贡献 {points} 分
      </p>
      <ul className="recipient-list" aria-label="选手出货记录" tabIndex={0}>
        {records.map(({ user, date, count }) => (
          <li key={user.uid + date}>
            <Link to={detailPath(user, archive, date)}>
              <Avatar uid={user.uid} />
              <strong>{user.name}</strong>
              <span>{dateText(date)}</span>
              <b>{count} 件</b>
              <ChevronRight />
            </Link>
          </li>
        ))}
      </ul>
    </dialog>
  )
}

const pageSize = 8
const labels = { copies: "件数", recipients: "人数", points: "积分" }
const units = { copies: " 件", recipients: " 人", points: " 分" }
const metrics = Object.keys(orderings) as Ordering[]
const initial = { query: "", type: "", element: "", page: 0, order: "copies" as Ordering }

export function DropBoard({
  drops,
  archive,
  item,
  showItem,
}: {
  drops: Drop[]
  archive?: Archive
  item: string
  showItem: (id: string) => void
}) {
  const [filter, setFilter] = useState(initial)
  const { query, type, element, page, order } = filter
  function change(values: Partial<typeof initial>) {
    setFilter({ ...filter, page: 0, ...values })
  }
  const filtered = drops.filter((drop) => matchesDrop(drop, type, element, query))
  const ranking = rankDrops(filtered, order)
  const max = ranking[0]?.[order] || 1
  const pages = Math.ceil(ranking.length / pageSize)
  const selected = drops.find((drop) => drop.item.id === item)
  const types = new Set(drops.map((drop) => kindOf(drop.item)))
  const attrs = new Set(drops.map((drop) => elementOf(drop.item)))
  const active = query || type || element
  return (
    <section className="drop-board">
      <div className="panel-top">
        <h2>道具出货榜</h2>
        <div className="segments" role="group" aria-label="出货榜排序">
          {metrics.map((key) => (
            <button
              key={key}
              aria-pressed={key === order}
              aria-label={orderings[key]}
              onClick={() => change({ order: key })}
            >
              {labels[key]}
            </button>
          ))}
        </div>
      </div>
      {drops.length ? (
        <>
          <div className="drop-filters">
            <label className="control">
              <Search />
              <input
                type="search"
                placeholder="道具名或编号"
                aria-label="搜索出货道具"
                value={query}
                onChange={(e) => change({ query: e.target.value })}
              />
            </label>
            <select
              aria-label="出货类别"
              value={type}
              onChange={(e) => change({ type: e.target.value })}
            >
              <option value="">全部类别</option>
              {[...itemTypes, "未收录"]
                .filter((t) => types.has(t))
                .map((t) => (
                  <option key={t}>{t}</option>
                ))}
            </select>
            <select
              aria-label="出货属性"
              value={element}
              onChange={(e) => change({ element: e.target.value })}
            >
              <option value="">全部属性</option>
              {[...elements, "未标注"]
                .filter((el) => attrs.has(el))
                .map((el) => (
                  <option key={el}>{el}</option>
                ))}
            </select>
          </div>
          {ranking.length ? (
            <>
              <div className="drop-columns">
                <span>排名</span>
                <span>道具</span>
                {metrics.map((key) => (
                  <span className={order === key ? "measured" : ""} key={key}>
                    {labels[key]}
                    {order === key && " ↓"}
                  </span>
                ))}
              </div>
              <ol>
                {ranking.slice(page * pageSize, (page + 1) * pageSize).map((row) => (
                  <li key={row.item.id}>
                    <button
                      className="drop-row"
                      onClick={() => showItem(row.item.id)}
                      aria-haspopup="dialog"
                    >
                      <Rank rank={row.rank} />
                      <span className="drop-item">
                        <Picture item={row.item} decorative />
                        <span>
                          <strong title={row.item.name}>{row.item.name}</strong>
                          <span className="bar-track">
                            <span style={{ transform: `scaleX(${row[order] / max})` }} />
                          </span>
                        </span>
                      </span>
                      {metrics.map((key) => (
                        <b className={order === key ? "measured" : ""} key={key}>
                          {row[key]}
                          <span className="sr-only">{units[key]}</span>
                        </b>
                      ))}
                      <ChevronRight className="go" />
                    </button>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <Empty title="没有符合条件的道具" />
          )}
          <div className="drop-pages">
            <span aria-live="polite">共 {ranking.length} 种道具</span>
            {active && (
              <button className="text-action" onClick={() => setFilter({ ...initial, order })}>
                清除条件
              </button>
            )}
            {pages > 1 && (
              <div>
                <button
                  className="icon-button"
                  aria-label="出货榜上一页"
                  disabled={!page}
                  onClick={() => change({ page: page - 1 })}
                >
                  <ChevronLeft />
                </button>
                {page + 1} / {pages}
                <button
                  className="icon-button"
                  aria-label="出货榜下一页"
                  disabled={page >= pages - 1}
                  onClick={() => change({ page: page + 1 })}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </div>
        </>
      ) : (
        <Empty title="报分记录中没有道具" />
      )}
      {selected && <DropDialog drop={selected} archive={archive} close={() => showItem("")} />}
      {item && !selected && (
        <p role="status">
          该道具没有公开出货记录。
          <button className="text-action" onClick={() => showItem("")}>
            关闭
          </button>
        </p>
      )}
    </section>
  )
}
