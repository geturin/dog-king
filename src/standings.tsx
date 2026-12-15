import { useMemo, useState } from "react"
import { Link, useParams, useSearchParams } from "react-router-dom"
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Crown,
  History,
  ListChecks,
  PenLine,
  Trophy,
} from "lucide-react"
import { useResource } from "./api"
import {
  countItems,
  dateSpan,
  dateText,
  detailPath,
  itemFor,
  rankOf,
  resultsPath,
  type Item,
  type Player,
  type Results,
  type Season,
} from "./model"
import { Avatar, Back, Empty, LoadState, Medal, Picture } from "./ui"
import { Trend } from "./Trend"

function MatchHeader({ data }: { data?: Results }) {
  return (
    <section className="match-header container">
      <div className="match-copy">
        <h1>狗王争霸赛</h1>
        <p>
          <CalendarDays />
          计分日期<span>{data ? dateText(data.score_date) : "读取中…"}</span>
        </p>
        {data && data.open_date !== data.score_date && (
          <span className="open-until">
            排行榜开分至{" "}
            {dateText(data.open_date, data.open_date?.slice(0, 4) !== data.score_date?.slice(0, 4))}
          </span>
        )}
        <Link className="primary report-link" to="/Update">
          <PenLine />
          我要报分
          <ArrowRight />
        </Link>
      </div>
      <img
        className="champion"
        src="/art/champion.webp"
        fetchPriority="high"
        alt="戴王冠的狗王捧着奖杯"
      />
    </section>
  )
}

function ItemStrip({ ids, items }: { ids: string[]; items: Map<string, Item> }) {
  return (
    <span className="strip">
      {ids.slice(0, 6).map((id, i) => (
        <Picture key={i} item={itemFor(items, id)} />
      ))}
      {ids.length > 6 && <span>+{ids.length - 6}</span>}
      {!ids.length && <span>未抽到道具</span>}
    </span>
  )
}

function Ranking({ data, compact = false }: { data: Results; compact?: boolean }) {
  const players = compact ? data.users.slice(0, 5) : data.users
  const map = useMemo(() => new Map(data.items.map((item) => [item.id, item])), [data.items])
  return (
    <section className={`panel ranking ${compact ? "short" : "full"}`}>
      <div className="panel-top">
        <h2>
          <Trophy className="gold-icon" />
          积分排行榜
        </h2>
        {compact ? (
          <Link className="more" to="/leaderboard">
            查看全部
            <ChevronRight />
          </Link>
        ) : (
          <span className="minor-text">{players.length} 人上榜</span>
        )}
      </div>
      <ol>
        {players.map((user) => {
          const place = rankOf(players, user)
          const ids = [...new Set(user.days.flatMap((day) => day.ids))]
          return (
            <li key={user.uid}>
              <Link to={detailPath(user, data.archive)} className="rank-row">
                <Medal rank={place} />
                <Avatar uid={user.uid} />
                <span className="player-name">{user.name}</span>
                {!compact && (
                  <span className="bar-track">
                    <span
                      style={{
                        width: (100 * user.total_score) / Math.max(1, players[0].total_score) + "%",
                      }}
                    />
                  </span>
                )}
                <span className="points">
                  {user.total_score}
                  <small>分</small>
                </span>
                <ChevronRight className="go" />
                {ids.length > 0 && (
                  <span className="rank-tip">
                    <ItemStrip ids={ids} items={map} />
                  </span>
                )}
              </Link>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function DailyRows({ data }: { data: Results }) {
  const days = useMemo(
    () => [...new Set(data.users.flatMap((user) => user.days.map((day) => day.date)))].sort().reverse(),
    [data],
  )
  const [date, setDate] = useState(days[0])
  const items = new Map(data.items.map((item) => [item.id, item]))
  const rows = data.users
    .map((user) => ({ user, day: user.days.find((day) => day.date === date) }))
    .filter((row) => row.day !== undefined)
    .sort((a, b) => b.day!.score - a.day!.score)
  return (
    <section className="panel daily">
      <div className="panel-top">
        <h2>
          <ListChecks className="blue-icon" />
          每日报分
        </h2>
        <div className="select-date">
          <select aria-label="选择报分记录日期" value={date} onChange={(e) => setDate(e.target.value)}>
            {days.map((day) => (
              <option key={day} value={day}>
                {dateText(day)}
              </option>
            ))}
          </select>
          <ChevronDown />
        </div>
      </div>
      <ul>
        {rows.map(({ user, day }) => (
          <li key={user.uid}>
            <Link to={detailPath(user, data.archive, date)} className="daily-row">
              <Avatar uid={user.uid} />
              <span className="player-name">{user.name}</span>
              <ItemStrip ids={day!.ids} items={items} />
              <span className="points">
                {day!.score}
                <small>分</small>
              </span>
              <ChevronRight className="go" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function BoardPage({ home = false }: { home?: boolean }) {
  const { archive } = useParams()
  const state = useResource<Results>(resultsPath(archive))
  const { data } = state
  return (
    <main>
      {home && <MatchHeader data={data} />}
      <div className={`container board ${home ? "" : "page"}`}>
        {!home && (
          <div className="page-title">
            {archive && <Back to="/history">历史记录</Back>}
            <h1>{archive ? data?.archive?.title || "历史赛况" : "总分排行榜"}</h1>
            {data && (
              <p>
                {archive && "只读 · "}
                {data.open_date ? `开分至 ${dateText(data.open_date)}` : "暂无开分日期"}
              </p>
            )}
          </div>
        )}
        {!data ? (
          <section className="panel">
            <LoadState {...state} />
          </section>
        ) : data.users.length ? (
          <>
            <div
              className={`board-grid ${home ? "" : "detailed"}`}
              key={(archive || "current") + String(home)}
            >
              <Ranking data={data} compact={home} />
              <Trend data={data} compact={home} />
            </div>
            <DailyRows key={archive || "current"} data={data} />
          </>
        ) : (
          <section className="panel">
            <Empty title="暂无已公开的积分">
              {!archive && <p>开分至 {dateText(data.open_date)}，报分公开后会在这里显示。</p>}
              <Link to="/history" className="more">
                <History />
                查看历史记录
                <ChevronRight />
              </Link>
            </Empty>
          </section>
        )}
      </div>
    </main>
  )
}

export function HistoryPage() {
  const state = useResource<Season[]>("/history")
  return (
    <main className="container page narrow">
      <div className="page-title">
        <h1>历史记录</h1>
        <p>查看往期排名、积分走势和个人抽取记录。</p>
      </div>
      <section className="panel seasons">
        {!state.data ? (
          <LoadState {...state} />
        ) : !state.data.length ? (
          <Empty title="还没有历史记录">
            <p>归档后的赛事会自动出现在这里。</p>
          </Empty>
        ) : (
          <ul>
            {state.data.map((event) => (
              <li key={event.id}>
                {event.error ? (
                  <div className="season-row unavailable">
                    <History />
                    <div>
                      <strong>{event.title}</strong>
                      <span>{event.error}</span>
                    </div>
                  </div>
                ) : (
                  <Link className="season-row" to={"/history/" + event.id}>
                    <span className="season-icon">
                      <Trophy />
                    </span>
                    <div>
                      <strong>{event.title}</strong>
                      <span>
                        {event.start_date ? dateSpan(event.start_date, event.last_date) : "无报分记录"}{" "}
                        <span className="season-size">· {event.count} 人上榜</span>
                      </span>
                    </div>
                    {event.leaders.length > 0 && (
                      <div className="winner">
                        <Crown className="gold-icon" />
                        {event.leaders.join("、")}
                        <b>{event.high_score} 分</b>
                      </div>
                    )}
                    <ChevronRight className="go" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}

function PlayerDetails({
  data,
  user,
  selectedDate,
}: {
  data: Results
  user: Player
  selectedDate: string | null
}) {
  const items = new Map(data.items.map((item) => [item.id, item]))
  const days = user.days.slice().reverse()
  return (
    <>
      <div className="player-head">
        <Avatar uid={user.uid} />
        <div>
          <h1>{user.name}</h1>
          <p>
            {data.archive?.title || "本期赛况"} · 第 {rankOf(data.users, user)} 名 · {days.length} 天报分
          </p>
        </div>
        <strong className="total">{user.total_score} 分</strong>
      </div>
      <section className="panel records">
        <h2>
          <CalendarDays className="blue-icon" />
          报分明细
        </h2>
        {days.map((day) => (
          <details key={day.date} open={day.date === (selectedDate || days[0].date)}>
            <summary>
              <span>{dateText(day.date)}</span>
              <span>{day.ids.length} 件</span>
              <span className="points">
                {day.score}
                <small>分</small>
              </span>
              <ChevronDown />
            </summary>
            <ul className="record-list">
              {countItems(day.ids).map(([id, count]) => {
                const item = itemFor(items, id)
                return (
                  <li key={id}>
                    <Picture item={item} />
                    <div>
                      <strong>{item.name}</strong>
                      <span>
                        {item.score} 分 × {count}
                      </span>
                    </div>
                  </li>
                )
              })}
              {!day.ids.length && <li>当日已提交，未抽到道具。</li>}
            </ul>
          </details>
        ))}
      </section>
    </>
  )
}

export function PlayerPage() {
  const [params] = useSearchParams()
  const archive = params.get("archive")
  const state = useResource<Results>(resultsPath(archive))
  const user = state.data?.users.find((u) => String(u.uid) === params.get("uid"))
  return (
    <main className="container page narrow">
      <Back to={archive ? "/history/" + encodeURIComponent(archive) : "/leaderboard"}>
        {archive ? "返回历史赛况" : "返回排行榜"}
      </Back>
      {!state.data ? (
        <LoadState {...state} />
      ) : !user ? (
        <section className="panel">
          <h1>个人明细</h1>
          <Empty title="未找到该选手的公开记录" />
        </section>
      ) : (
        <PlayerDetails data={state.data} user={user} selectedDate={params.get("date")} />
      )}
    </main>
  )
}
