import { ChartSpline } from "lucide-react"
import { useMemo, useState } from "react"
import { chartDates, dateText, itemFor, series, type Day, type Results } from "./model"
import { Picture } from "./ui"

const palette = ["#3475f6", "#fe9945", "#16b79b", "#9870ef", "#f36286", "#0786a1", "#bb7a26", "#72a431"]

function niceStep(max: number) {
  const unit = Math.pow(10, Math.floor(Math.log10(Math.max(max / 4, 1))))
  return unit * ([1, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x * unit * 4 >= max) || 10)
}

const width = 600
const height = 224
function curve(points: { x: number; y: number }[]) {
  return points
    .map(({ x, y }, index) => {
      if (index === 0) return `M${x},${y}`
      const before = points[index - 1]
      const bend = (x - before.x) * 0.32
      const previous = points[index - 2] || before
      const next = points[index + 1] || points[index]
      // Limit slopes to the adjacent intervals so the curve never overshoots a score.
      const slope = (a: number, b: number) => (a * b > 0 ? ((2 * a * b) / (a + b)) * 0.32 : 0)
      const left = slope(before.y - previous.y, y - before.y)
      const right = slope(y - before.y, next.y - y)
      return `C${before.x + bend},${before.y + left} ${x - bend},${y - right} ${x},${y}`
    })
    .join(" ")
}

function Graph({ data, compact, cumulative }: { data: Results; compact: boolean; cumulative: boolean }) {
  const dates = useMemo(() => chartDates(data), [data])
  const names = compact ? data.users.slice(0, 5) : data.users
  const colors = names.map((_, i) => palette[i] || `hsl(${(i * 137 + 23) % 360},65%,42%)`)
  const [focus, setFocus] = useState<number | null>(null)
  const [index, setIndex] = useState<number | null>(null)
  const lines = names.map((user, i) => ({ user, i, days: series(user, dates, cumulative) }))
  const visible = lines.filter((line) => focus === null || focus === line.user.uid)
  const step = niceStep(
    Math.max(...visible.map((line) => Math.max(...line.days.map((day) => day.score)))),
  )
  const getX = (i: number) => (dates.length <= 1 ? 0.5 : i / (dates.length - 1))
  const getY = (day: Day) => 1 - day.score / (step * 4)
  const colorsFor = (i: number) => (focus !== null && focus !== names[i].uid ? "#b0bfd2" : colors[i])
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
          aria-valuetext={dates[index ?? dates.length - 1]}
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
            <defs>
              <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colors[0]} stopOpacity=".11" />
                <stop offset="100%" stopColor={colors[0]} stopOpacity=".01" />
              </linearGradient>
            </defs>
            {visible
              .slice()
              .reverse()
              .map(({ days, i }) => {
                const path = curve(days.map((day, j) => ({ x: getX(j) * width, y: getY(day) * height })))
                return (
                  <g key={i}>
                    {i === 0 && dates.length > 1 && (
                      <path fill="url(#shade)" d={`${path} L${width},${height} L0,${height} Z`} />
                    )}
                    <path
                      fill="none"
                      d={path}
                      stroke={colors[i]}
                      strokeWidth="3"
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
            <i style={{ color: colorsFor(i) }} />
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
        <h2>
          <ChartSpline className="blue-icon" />
          积分走势
        </h2>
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
