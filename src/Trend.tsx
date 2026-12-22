import { useMemo, useState } from "react"
import { chartDates, dateText, itemFor, series, type Day, type Results } from "./model"
import { Picture } from "./ui"

// Repeat the four spot inks used for the portraits, with a second stroke style
// where two players share an ink. Selecting a name always isolates one series.
const inks = ["#d53225", "#793887", "#793887", "#d53225", "#007849", "#2148b8", "#2148b8", "#007849"]
const patterns = ["", "7 5", "2 4", "11 4 2 4"]
function dash(uid: number) {
  const index = (((uid - 1) % 16) + 16) % 16
  const paired = index % 4 >= 2
  return patterns[(index >= 8 ? 2 : 0) + Number(paired)]
}

function niceStep(max: number) {
  const unit = Math.pow(10, Math.floor(Math.log10(Math.max(max / 4, 1))))
  return unit * ([1, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x * unit * 4 >= max) || 10)
}

const width = 600
const height = 224
function Graph({ data, compact, cumulative }: { data: Results; compact: boolean; cumulative: boolean }) {
  const dates = useMemo(() => chartDates(data), [data])
  const names = compact ? data.users.slice(0, 5) : data.users
  const colors = names.map((u) => inks[(((u.uid - 1) % 8) + 8) % 8])
  const [focus, setFocus] = useState<number | null>(null)
  const [index, setIndex] = useState<number | null>(null)
  const lines = names.map((user, i) => ({ user, i, days: series(user, dates, cumulative) }))
  const visible = lines.filter((line) => focus === null || focus === line.user.uid)
  const step = niceStep(
    Math.max(...visible.map((line) => Math.max(...line.days.map((day) => day.score)))),
  )
  const getX = (i: number) => (dates.length <= 1 ? 0.5 : i / (dates.length - 1))
  const getY = (day: Day) => 1 - day.score / (step * 4)
  const colorsFor = (i: number) => (focus !== null && focus !== names[i].uid ? "#b7b6b3" : colors[i])
  const itemMap = new Map(data.items.map((item) => [item.id, item]))
  const ticks = [
    ...new Set(
      Array.from({ length: Math.min(7, dates.length) }, (_, i) =>
        Math.round((i * (dates.length - 1)) / Math.max(1, Math.min(6, dates.length - 1))),
      ),
    ),
  ]
  return (
    <>
      <div className="graph">
        <div className="grid-lines">
          {[0, 1, 2, 3, 4].map((n) => (
            <div key={n}>
              <span>{n * step}</span>
            </div>
          ))}
        </div>
        <div
          className="plot"
          role="slider"
          tabIndex={0}
          aria-label="选择日期查看选手积分"
          aria-valuemin={1}
          aria-valuemax={dates.length}
          aria-valuenow={(index ?? dates.length - 1) + 1}
          aria-valuetext={[
            dates[index ?? dates.length - 1],
            ...visible.map(
              ({ user, days }) =>
                user.name + " " + (days[index ?? dates.length - 1]?.score ?? 0) + " 分",
            ),
          ].join("，")}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setIndex(null)
              return
            }
            if (!["ArrowRight", "ArrowLeft"].includes(event.key)) return
            event.preventDefault()
            setIndex((i) =>
              Math.min(
                dates.length - 1,
                Math.max(0, (i ?? dates.length - 1) + (event.key === "ArrowRight" ? 1 : -1)),
              ),
            )
          }}
          onFocus={() => setIndex((i) => i ?? dates.length - 1)}
          onBlur={() => setIndex(null)}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
            setIndex(Math.round(x * (dates.length - 1)))
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") setIndex(null)
          }}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            setIndex(
              Math.round(
                Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * (dates.length - 1),
              ),
            )
          }}
        >
          <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
            {visible
              .slice()
              .reverse()
              .map(({ days, i }) => {
                const path = days
                  .map((day, j) => `${j === 0 ? "M" : "L"}${getX(j) * width},${getY(day) * height}`)
                  .join(" ")
                return (
                  <g key={i}>
                    <path
                      fill="none"
                      d={path}
                      stroke={colors[i]}
                      strokeWidth={i === 0 || focus !== null ? 3.3 : 2.3}
                      strokeDasharray={dash(names[i].uid)}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                )
              })}
          </svg>
          {visible.map(({ days, i }) =>
            days.map((day, j) =>
              dates.length <= 14 || j === index || j === days.length - 1 ? (
                <i
                  key={i + "-" + j}
                  className={index === j ? "point picked" : "point"}
                  style={{ left: getX(j) * 100 + "%", top: getY(day) * 100 + "%", color: colors[i] }}
                />
              ) : null,
            ),
          )}
          {index !== null && (
            <div className="crosshair" style={{ left: getX(index) * 100 + "%" }}>
              <div className={getX(index) > 0.5 ? "chart-tip on-left" : "chart-tip"} aria-live="polite">
                <strong>
                  {dateText(dates[index], false)} · {cumulative ? "累计" : "当日"}
                </strong>
                {visible.slice(0, 8).map(({ user, days, i }) => (
                  <div key={user.uid} className="tip-line">
                    <i style={{ backgroundColor: colors[i] }} />
                    <span>{user.name}</span>
                    {days[index].ids.slice(0, 2).map((id, n) => (
                      <Picture key={n} item={itemFor(itemMap, id)} />
                    ))}
                    <b>{days[index].score} 分</b>
                  </div>
                ))}
                {visible.length > 8 && <div>点击下方名字可单独查看</div>}
              </div>
            </div>
          )}
        </div>
        <div className="axis-dates">
          {ticks.map((j, n) => (
            <span
              key={j}
              className={
                ticks.length >= 6 && n > 0 && n < ticks.length - 1 && n % 2 === 1 ? "minor" : ""
              }
              style={{ left: getX(j) * 100 + "%" }}
            >
              {dates[j].slice(5).replace("-", "/")}
            </span>
          ))}
        </div>
      </div>
      <div className="legend">
        {names.map((user, i) => (
          <button
            key={user.uid}
            type="button"
            aria-pressed={focus === user.uid}
            title={focus === user.uid ? "显示全部" : "单独查看" + user.name}
            onClick={() => {
              setFocus((prev) => (prev === user.uid ? null : user.uid))
              setIndex(null)
            }}
          >
            <svg className="sample" viewBox="0 0 28 10" aria-hidden="true">
              <path
                d="M0 5H28"
                stroke={colorsFor(i)}
                strokeWidth="2.5"
                strokeDasharray={dash(user.uid)}
              />
              <circle cx="14" cy="5" r="3" stroke={colorsFor(i)} strokeWidth="2" fill="var(--page)" />
            </svg>
            {user.name}
          </button>
        ))}
      </div>
    </>
  )
}

export function Trend({ data, compact = false }: { data: Results; compact?: boolean }) {
  const [cumulative, change] = useState(true)
  return (
    <section className="panel trend">
      <div className="panel-top">
        <h2>积分走势</h2>
        <div className="segments" role="group" aria-label="积分统计方式">
          <button aria-pressed={cumulative} onClick={() => change(true)}>
            累计
          </button>
          <button aria-pressed={!cumulative} onClick={() => change(false)}>
            每日
          </button>
        </div>
      </div>
      <Graph data={data} compact={compact} cumulative={cumulative} />
    </section>
  )
}
