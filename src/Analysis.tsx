import { useMemo, useState } from "react"
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom"
import { ArrowUpRight, CalendarDays, ChevronRight, RotateCcw } from "lucide-react"
import { useResource } from "./api"
import {
  analysisPath,
  analyze,
  type DailyStats,
  type PlayerStats,
  type Slice,
  type Summary,
} from "./analytics"
import { dateText, detailPath, resultsPath, type Archive, type Results, type Season } from "./model"
import { Avatar, Back, Empty, LoadState } from "./ui"
import { DropBoard } from "./DropBoard"

function SeasonSelect({ archive }: { archive?: Archive }) {
  const seasons = useResource<Season[]>("/history")
  const navigate = useNavigate()
  const available = seasons.data?.filter((season) => !season.error) || []
  return (
    <>
      <select
        aria-label="选择场次"
        value={archive?.id ?? ""}
        onChange={(e) => navigate(analysisPath(e.target.value))}
      >
        <option value="">本期赛况</option>
        {archive && !available.some((event) => event.id === archive.id) && (
          <option value={archive.id}>{archive.title}</option>
        )}
        {available.map((event) => (
          <option key={event.id} value={event.id}>
            {event.title}
          </option>
        ))}
      </select>
      {seasons.error && (
        <button className="text-action" onClick={seasons.retry}>
          重新载入场次
        </button>
      )}
    </>
  )
}

function SummaryStats({ summary }: { summary: Summary }) {
  return (
    <dl className="totals" aria-label="所选范围统计" aria-live="polite">
      <div>
        <dt>出货总数</dt>
        <dd>
          {summary.copies}
          <small>件</small>
        </dd>
        <dd>共 {summary.drops.length} 种道具</dd>
      </div>
      <div>
        <dt>报分人数</dt>
        <dd>
          {summary.players.length}
          <small>人</small>
        </dd>
        <dd>累计报分 {summary.reports} 次</dd>
      </div>
      <div>
        <dt>重复出货</dt>
        <dd>
          {summary.repeats}
          <small>件</small>
        </dd>
        <dd>占出货 {share(summary.repeats, summary.copies)}</dd>
      </div>
      <div>
        <dt>贡献积分</dt>
        <dd>
          {summary.points}
          <small>分</small>
        </dd>
        <dd>选手中位数 {summary.medianScore} 分</dd>
      </div>
    </dl>
  )
}

function share(count: number, total: number) {
  return total ? Number(((100 * count) / total).toFixed(1)) + "%" : "暂无"
}

function Breakdown({ summary }: { summary: Summary }) {
  const [group, setGroup] = useState<"type" | "element" | "tier">("type")
  const element = group === "element"
  const slices = element ? summary.attributes : summary.kinds
  return (
    <section className="analysis-side breakdown">
      <div className="panel-top">
        <h2>出货构成</h2>
        <div className="segments" role="group" aria-label="查看构成">
          <button aria-pressed={group === "type"} onClick={() => setGroup("type")}>
            类别
          </button>
          <button aria-pressed={element} onClick={() => setGroup("element")}>
            属性
          </button>
          <button aria-pressed={group === "tier"} onClick={() => setGroup("tier")}>
            分值
          </button>
        </div>
      </div>
      {slices.length && group === "tier" ? (
        <table className="score-mix" aria-label="各分档的出货和积分贡献">
          <thead>
            <tr>
              <th scope="col">单件分值</th>
              <th scope="col">件数</th>
              <th scope="col">贡献积分</th>
              <th scope="col">积分占比</th>
            </tr>
          </thead>
          <tbody>
            {summary.tiers.map((tier) => (
              <tr key={tier.score}>
                <th scope="row">{tier.score} 分</th>
                <td>{tier.copies}</td>
                <td>{tier.points}</td>
                <td>
                  {share(tier.points, summary.points)}
                  <span className="bar-track" aria-hidden="true">
                    <span style={{ width: share(tier.points, summary.points || 1) }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : slices.length ? (
        <div className={element ? "breakdown-list elements" : "breakdown-list"}>
          {!element && <Donut total={summary.copies} slices={slices} />}
          <ul>
            {slices.map((slice) => (
              <li key={slice.name}>
                <span>{slice.name}</span>
                {element && (
                  <span className="bar-track">
                    <span style={{ width: share(slice.copies, slices[0].copies) }} />
                  </span>
                )}
                <strong>{slice.copies} 件</strong>
                <span>{share(slice.copies, summary.copies)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p>当前筛选范围内没有出货。</p>
      )}
    </section>
  )
}

function Donut({ total, slices }: { total: number; slices: Slice[] }) {
  const ring = 2 * Math.PI * 48
  return (
    <svg className="donut" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <pattern
          id="ink-hatch"
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(35)"
        >
          <path d="M0 0V4" stroke="var(--accent)" strokeWidth="4" />
        </pattern>
      </defs>
      {slices.map((slice, i) => {
        const distance = (ring * slice.copies) / total
        const offset = (ring * slices.slice(0, i).reduce((sum, s) => sum + s.copies, 0)) / total
        return (
          <circle
            key={slice.name}
            cx="60"
            cy="60"
            r="48"
            fill="none"
            stroke={["var(--accent)", "var(--ink)", "url(#ink-hatch)", "var(--muted)"][i]}
            strokeWidth="20"
            transform="rotate(-90 60 60)"
            strokeDasharray={`${slices.length === 1 ? distance : Math.max(distance - 2, distance * 0.75)} ${ring}`}
            strokeDashoffset={-offset}
          />
        )
      })}
    </svg>
  )
}

const dailyMetrics = { copies: "件数", average: "人均", points: "积分" }
type DailyMetric = keyof typeof dailyMetrics
function DailyChart({
  daily,
  date,
  select,
}: {
  daily: DailyStats[]
  date: string
  select: (date: string) => void
}) {
  const [metric, change] = useState<DailyMetric>("copies")
  const unit = metric === "points" ? "分" : "件"
  const value = (day: DailyStats) => (metric === "average" ? day.copies / day.people : day[metric])
  const format = (v: number) => Number(v.toFixed(1))
  const high = Math.max(0, ...daily.map(value))
  const peak = daily.filter((day) => value(day) === high)
  const shortDate = (date: string) => date.slice(5).replace("-", "/")
  const selected = daily.find((day) => day.date === date)
  return (
    <section className="analysis-side">
      <div className="panel-top">
        <h2>每日出货</h2>
        <div className="segments" role="group" aria-label="每日出货指标">
          {(Object.keys(dailyMetrics) as DailyMetric[]).map((key) => (
            <button key={key} onClick={() => change(key)} aria-pressed={metric === key}>
              {dailyMetrics[key]}
            </button>
          ))}
        </div>
      </div>
      <div className="daily-bars">
        {daily.map((day) => (
          <button
            key={day.date}
            aria-pressed={date === day.date}
            title={`${dateText(day.date)} · ${day.people} 人 · ${day.copies} 件 · ${day.points} 分`}
            aria-description={`筛选 ${dateText(day.date)}，${dailyMetrics[metric]} ${format(value(day))} ${unit}`}
            onClick={() => select(date === day.date ? "" : day.date)}
          >
            <span className="bar-space">
              <b>
                {format(value(day))}
                <span className="sr-only"> {unit}</span>
              </b>
              <i
                className={value(day) === high ? "peak" : ""}
                style={{ height: share(value(day), high || 1) }}
              />
            </span>
            <span>{shortDate(day.date)}</span>
          </button>
        ))}
      </div>
      <p className="chart-caption">
        {selected ? (
          <>
            {shortDate(selected.date)} · {selected.people} 人报分 · {selected.copies} 件 ·{" "}
            {selected.points} 分
          </>
        ) : high ? (
          <>
            最高 {format(high)} {unit} ·{" "}
            {peak.length > 3
              ? `共 ${peak.length} 天并列`
              : peak.map((d) => shortDate(d.date)).join("、")}
          </>
        ) : (
          "暂无出货"
        )}
        <span>{selected ? "再点取消筛选" : "点击柱形筛选日期"}</span>
      </p>
    </section>
  )
}

const playerMetrics = {
  copies: "出货件数",
  distinct: "道具种类",
  repeats: "重复件数",
  peak: "单日最多",
  points: "积分",
  days: "报分天数",
}
type PlayerMetric = keyof typeof playerMetrics
function Comparison({
  players,
  archive,
  date,
}: {
  players: PlayerStats[]
  archive?: Archive
  date: string
}) {
  const [metric, change] = useState<PlayerMetric>("copies")
  const rows = [...players].sort(
    (a, b) => b[metric] - a[metric] || b.points - a.points || a.user.uid - b.user.uid,
  )
  const keys = Object.keys(playerMetrics) as PlayerMetric[]
  return (
    <section className="comparison">
      <div className="panel-top">
        <h2>选手对比</h2>
        <select
          aria-label="选手排序"
          value={metric}
          onChange={(e) => change(e.target.value as PlayerMetric)}
        >
          {keys.map((key) => (
            <option key={key} value={key}>
              按{playerMetrics[key]}排序
            </option>
          ))}
        </select>
      </div>
      <div className="compare-scroll" role="region" aria-label="选手明细">
        <table>
          <thead>
            <tr>
              <th scope="col">选手</th>
              {keys.map((key) => (
                <th key={key} scope="col" aria-sort={metric === key ? "descending" : undefined}>
                  <button onClick={() => change(key)}>
                    {playerMetrics[key]}
                    {metric === key ? " ↓" : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.user.uid}>
                <th scope="row">
                  <Link to={detailPath(row.user, archive, date)}>
                    <Avatar uid={row.user.uid} />
                    {row.user.name}
                    <ChevronRight />
                  </Link>
                </th>
                {keys.map((key) => (
                  <td key={key} className={metric === key ? "measured" : undefined}>
                    {metric === key && (
                      <i aria-hidden="true" style={{ width: share(row[key], rows[0][key] || 1) }} />
                    )}
                    {row[key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Dashboard({ data }: { data: Results }) {
  const [params, setParams] = useSearchParams()
  const player = params.get("player") || "",
    date = params.get("date") || "",
    item = params.get("item") || ""
  const summary = useMemo(() => analyze(data, player, date), [data, player, date])
  const dates = useMemo(
    () => [...new Set(data.users.flatMap((u) => u.days.map((d) => d.date)))].sort(),
    [data],
  )
  function update(key: "player" | "date" | "item", value: string) {
    const next = new URLSearchParams(params)
    next.delete("item")
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const reset = () => setParams({}, { replace: true })
  return (
    <>
      <div className="analysis-filters">
        <SeasonSelect archive={data.archive} />
        <select aria-label="选择选手" value={player} onChange={(e) => update("player", e.target.value)}>
          <option value="">全部选手</option>
          {data.users.map((u) => (
            <option key={u.uid} value={u.uid}>
              {u.name}
            </option>
          ))}
        </select>
        <select aria-label="选择统计日期" value={date} onChange={(e) => update("date", e.target.value)}>
          <option value="">全部日期</option>
          {dates.map((d) => (
            <option key={d} value={d}>
              {dateText(d)}
            </option>
          ))}
        </select>
        {(date || player) && (
          <button className="text-action" onClick={reset}>
            <RotateCcw />
            重置筛选
          </button>
        )}
        <Link className="more" to={data.archive ? "/history/" + data.archive.id : "/leaderboard"}>
          {data.archive ? "历史赛况" : "总分排行榜"}
          <ArrowUpRight />
        </Link>
      </div>
      {!data.users.length ? (
        <Empty title="暂无已公开的报分">
          <Link to="/history">查看历史记录</Link>
        </Empty>
      ) : !summary.players.length ? (
        <Empty title="该选手或日期暂无公开记录">
          <button className="text-action" onClick={reset}>
            显示全部报分
          </button>
        </Empty>
      ) : (
        <>
          <SummaryStats summary={summary} />
          <div className="analysis-grid">
            <DropBoard
              drops={summary.drops}
              archive={data.archive}
              item={item}
              showItem={(id) => update("item", id)}
              key={player + "/" + date}
            />
            <div className="analysis-charts">
              <DailyChart daily={summary.daily} date={date} select={(d) => update("date", d)} />
              <Breakdown summary={summary} />
            </div>
          </div>
          <Comparison players={summary.players} archive={data.archive} date={date} />
          <div className="stat-notes">
            <p>只统计已开分的记录。出货占比按已报出的件数计算，无法据此推算实际抽卡概率。</p>
            <p>同一选手在所选范围内多次获得同一编号的道具，从第二件起算重复。零出货也计入报分次数。</p>
          </div>
        </>
      )}
    </>
  )
}

export function AnalysisPage() {
  const { archive } = useParams()
  const state = useResource<Results>(resultsPath(archive))
  const { data } = state
  return (
    <main className="container analysis">
      <div className="print-heading">
        <div>
          <h1>出货分析</h1>
          {data?.open_date && (
            <p>
              <CalendarDays />
              {archive && <span>只读 · </span>}开分至 <span>{dateText(data.open_date)}</span>
            </p>
          )}
        </div>
        <img src="/art/sandalphon.webp" alt="圣德芬的双色网点版画" fetchPriority="high" />
      </div>
      {!data ? (
        <>
          {archive && <Back to="/history">历史记录</Back>}
          <LoadState {...state} />
        </>
      ) : (
        <Dashboard key={archive ?? "live"} data={data} />
      )}
    </main>
  )
}
