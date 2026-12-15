export type User = { uid: number; name: string }
export type Session = { user: User | null; demo: boolean }
export type Item = {
  id: string
  name: string
  img: string
  dtype: number | null
  score: number
  element?: number
}
export type Entry = Item & {
  details: Partial<Record<"zo" | "bu" | "get", number>>
  override: number
}
export type Day = { date: string; score: number; ids: string[] }
export type Player = User & { total_score: number; days: Day[] }
export type Archive = { id: string; title: string }
export type Results = {
  archive?: Archive
  users: Player[]
  items: Item[]
  open_date: string | null
  score_date: string | null
  start_date: string | null
  last_date: string | null
}
export type Season = Archive &
  Pick<Results, "start_date" | "last_date" | "open_date"> & {
    count: number
    copies: number
    reports: number
    leaders: string[]
    high_score: number | null
    error?: string
  }
export type Pending = {
  score_date: string
  open_date: string
  missing: User[]
  registered: number
}
export type RecordsByDate = Record<string, string>
export const elements = ["火", "水", "土", "风", "光", "暗"]
export const itemTypes = ["武器", "召唤石", "自定义"]
export type SyncStatus = {
  state: "idle" | "running" | "done" | "error"
  message: string
  total: number
  completed: number
  failed: number
}

export function dateText(value?: string | null, withYear = true) {
  if (!value) return "未设置"
  const [year, month, day] = value.split("-").map(Number)
  return `${withYear ? year + "年" : ""}${month}月${day}日`
}

export function dateSpan(start: string | null, end: string | null) {
  if (!start || !end || start === end) return dateText(start || end)
  if (start.slice(0, 7) === end.slice(0, 7))
    return dateText(start) + " 至 " + Number(end.slice(8)) + "日"
  return `${dateText(start)} 至 ${dateText(end, start.slice(0, 4) !== end.slice(0, 4))}`
}

export function chartDates(results: Results) {
  if (!results.start_date || !results.open_date) return []
  // Calendar days, independent of the browser's time zone or daylight saving.
  const start = Date.parse(results.start_date)
  const span = (Date.parse(results.open_date) - start) / 86400000 + 1
  if (span > 366) {
    return [...new Set(results.users.flatMap((user) => user.days.map((day) => day.date)))].sort()
  }
  return Array.from({ length: span }, (_, i) =>
    new Date(start + i * 86400000).toISOString().slice(0, 10),
  )
}

export function series(user: Player, dates: string[], cumulative: boolean) {
  const byDate = new Map(user.days.map((day) => [day.date, day]))
  let running = 0
  return dates.map((date) => {
    const day = byDate.get(date)
    const score = day?.score || 0
    running += score
    return { date, score: cumulative ? running : score, ids: day?.ids || [] }
  })
}

export function countItems(ids: string[]) {
  const counts = new Map<string, number>()
  ids.forEach((id) => counts.set(id, (counts.get(id) || 0) + 1))
  return [...counts]
}

export function splitIds(ids?: string) {
  return ids ? ids.split(",").filter(Boolean) : []
}
export function rankOf(users: Player[], user: Player) {
  return users.findIndex((u) => u.total_score === user.total_score) + 1
}
export function detailPath(user: User, archive?: Archive, date?: string) {
  const params = new URLSearchParams({ uid: String(user.uid) })
  if (archive) params.set("archive", archive.id)
  if (date) params.set("date", date)
  return "/view?" + params.toString()
}
export function resultsPath(archive?: string | null) {
  return archive == null ? "/results" : "/results?archive=" + encodeURIComponent(archive)
}
export function defaultScore(entry: Entry) {
  return entry.dtype === 0 ? 3 : entry.dtype === 1 ? 1 : 0
}
export function setTier(items: Entry[], tier: number, ids: string[]) {
  const selected = new Set(ids)
  return items.map((item) => {
    const override = selected.has(item.id) ? tier : item.override === tier ? 0 : item.override
    return { ...item, override, score: override || defaultScore(item) }
  })
}
export function itemFor(map: Map<string, Item>, id: string): Item {
  return (
    map.get(id) || {
      id,
      name: `未收录道具 ${id}`,
      dtype: null,
      score: 0,
      img: "/dogking/images/unknown.svg",
    }
  )
}
