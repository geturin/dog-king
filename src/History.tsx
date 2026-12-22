import { useState } from "react"
import { Link } from "react-router-dom"
import { ArrowUpRight, ChevronRight, Crown, FileWarning } from "lucide-react"
import { analysisPath } from "./analytics"
import { useResource } from "./api"
import { dateSpan, type Season } from "./model"
import { Empty, LoadState } from "./ui"

const comparisons = {
  average: {
    label: "平均每次报分出货",
    unit: "件 / 次",
    value: (season: Season) => (season.reports ? season.copies / season.reports : null),
  },
  copies: { label: "总出货件数", unit: "件", value: (season: Season) => season.copies },
  count: { label: "上榜人数", unit: "人", value: (season: Season) => season.count },
  high: { label: "冠军积分", unit: "分", value: (season: Season) => season.high_score },
}
type Measure = keyof typeof comparisons

function SeasonChart({ events }: { events: Season[] }) {
  const [by, setBy] = useState<Measure>("average")
  const metric = comparisons[by]
  const values = events.map((event) => (event.error ? null : metric.value(event)))
  const max = Math.max(0, ...values.map((value) => value ?? 0))
  return (
    <>
      <div className="panel-top">
        <h2>历届对比</h2>
        <select aria-label="历届对比指标" value={by} onChange={(e) => setBy(e.target.value as Measure)}>
          {Object.entries(comparisons).map(([key, { label }]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <ul>
        {events.map((event, index) => {
          const value = values[index]
          return (
            <li key={event.id}>
              {event.error ? (
                <div className="season-row unavailable">
                  <FileWarning />
                  <div>
                    <strong>{event.title}</strong>
                    <span>{event.error}</span>
                  </div>
                </div>
              ) : (
                <>
                  <Link className="season-row" to={"/history/" + event.id}>
                    <div className="season-title">
                      <strong>{event.title}</strong>
                      <span>
                        {event.start_date ? dateSpan(event.start_date, event.last_date) : "无报分记录"}
                      </span>
                      <span>
                        {event.count} 人上榜 · {event.copies} 件出货 · 报分 {event.reports} 次
                      </span>
                    </div>
                    <div className="season-measure">
                      <b>
                        {value === null ? "暂无" : by === "average" ? value.toFixed(2) : value}{" "}
                        <small>{metric.unit}</small>
                      </b>
                      <span className="bar-track">
                        <span style={{ width: (max && value ? (100 * value) / max : 0) + "%" }} />
                      </span>
                    </div>
                    <div className="winner">
                      {event.leaders.length > 0 ? (
                        <>
                          <Crown className="section-icon" aria-label="冠军" />
                          <span>{event.leaders.join("、")}</span>
                          <b>{event.high_score} 分</b>
                        </>
                      ) : (
                        "暂无排名"
                      )}
                    </div>
                    <ChevronRight className="go" />
                  </Link>
                  <Link
                    className="more"
                    to={analysisPath(event.id)}
                    aria-label={event.title + "出货分析"}
                  >
                    出货分析
                    <ArrowUpRight />
                  </Link>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {by === "average" && (
        <p className="season-note">
          每位选手每天报分算一次，包含零出货。平均件数按该场总出货件数除以报分次数计算。
        </p>
      )}
    </>
  )
}

export function HistoryPage() {
  const state = useResource<Season[]>("/history")
  return (
    <main className="container archive-index">
      <div className="print-heading">
        <div>
          <h1>历史记录</h1>
          <p>往期排名与出货分析</p>
        </div>
        <img src="/art/vyrn.webp" alt="翻阅航海日志的碧" fetchPriority="high" />
      </div>
      <section className="panel seasons">
        {!state.data ? (
          <LoadState {...state} />
        ) : !state.data.length ? (
          <Empty title="还没有历史记录">
            <p>归档后的赛事会自动出现在这里。</p>
          </Empty>
        ) : (
          <SeasonChart events={state.data} />
        )}
      </section>
    </main>
  )
}
