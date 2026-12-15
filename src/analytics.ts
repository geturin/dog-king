import { countItems, elements, itemFor, itemTypes, type Item, type Results, type User } from "./model"

export const orderings = { copies: "出货件数", recipients: "获得人数", points: "贡献积分" }
export type Ordering = keyof typeof orderings
export type Occurrence = { user: User; date: string; count: number }
export type Drop = {
  item: Item
  copies: number
  recipients: number
  points: number
  records: Occurrence[]
}
export type PlayerStats = {
  user: User
  days: number
  copies: number
  distinct: number
  repeats: number
  points: number
  peak: number
}
export type DailyStats = { date: string; copies: number; people: number; points: number }
export type Slice = { name: string; copies: number }
export const kindOf = (item: Item) => itemTypes[item.dtype ?? -1] ?? "未收录"
export const elementOf = (item: Item) => elements[(item.element ?? 0) - 1] ?? "未标注"

export function analysisPath(archive?: string, filters: Record<string, string> = {}) {
  const path = archive ? `/history/${encodeURIComponent(archive)}/analysis` : "/analysis"
  const query = new URLSearchParams(filters).toString()
  return path + (query ? "?" + query : "")
}

export function rankDrops(drops: Drop[], by: Ordering = "copies") {
  const sorted = [...drops].sort(
    (a, b) =>
      b[by] - a[by] ||
      b.copies - a.copies ||
      b.recipients - a.recipients ||
      b.points - a.points ||
      a.item.id.localeCompare(b.item.id),
  )
  let rank = 0
  return sorted.map((drop, index) => {
    if (!index || sorted[index - 1][by] !== drop[by]) rank = index + 1
    return { ...drop, rank }
  })
}

export function matchesDrop({ item }: Drop, kind: string, element: string, search: string) {
  if (kind && kind !== kindOf(item)) return false
  if (element && element !== elementOf(item)) return false
  const normalize = (s: string) => s.trim().normalize("NFKC").toLowerCase()
  return normalize(item.name + " " + item.id).includes(normalize(search))
}

function slices(totals: Map<string, number>): Slice[] {
  return Array.from(totals, ([name, copies]) => ({ name, copies })).sort((a, b) => b.copies - a.copies)
}

export function median(values: number[]) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  return values.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

// Use only published reports, never an inventory lookup or another season's score.
// Each player's first copy is counted once over the filtered period, even across days.
export function analyze(data: Results, player = "", date = "") {
  const items = new Map(data.items.map((item) => [item.id, item]))
  const drops = new Map<string, Drop>()
  const byDay = new Map<string, DailyStats>()
  const kinds = new Map<string, number>()
  const attributes = new Map<string, number>()
  const byScore = new Map<number, number>()
  const players: PlayerStats[] = []
  let copies = 0,
    reports = 0,
    repeats = 0,
    points = 0

  for (const { uid, name, days } of data.users) {
    if (player && String(uid) !== player) continue
    const user = { uid, name }
    const seen = new Set<string>()
    const stats: PlayerStats = { user, days: 0, copies: 0, points: 0, peak: 0, distinct: 0, repeats: 0 }
    for (const day of days) {
      // The day picker/chart stays in context while inspecting one specific day.
      const daily = byDay.get(day.date) ?? { date: day.date, copies: 0, people: 0, points: 0 }
      daily.copies += day.ids.length
      daily.people++
      daily.points += day.score
      byDay.set(day.date, daily)
      if (date && day.date !== date) continue
      stats.days++
      stats.copies += day.ids.length
      stats.points += day.score
      stats.peak = Math.max(stats.peak, day.ids.length)
      for (const [id, count] of countItems(day.ids)) {
        const drop: Drop = drops.get(id) ?? {
          item: itemFor(items, id),
          copies: 0,
          recipients: 0,
          points: 0,
          records: [],
        }
        drop.records.push({ user, date: day.date, count })
        drop.copies += count
        drop.points += count * drop.item.score
        if (!seen.has(id)) {
          drop.recipients++
          seen.add(id)
        }
        drops.set(id, drop)
      }
    }
    if (!stats.days) continue
    stats.distinct = seen.size
    stats.repeats = stats.copies - stats.distinct
    players.push(stats)
    copies += stats.copies
    points += stats.points
    repeats += stats.repeats
    reports += stats.days
  }

  for (const drop of drops.values()) {
    const type = kindOf(drop.item),
      attribute = elementOf(drop.item)
    byScore.set(drop.item.score, (byScore.get(drop.item.score) ?? 0) + drop.copies)
    kinds.set(type, (kinds.get(type) ?? 0) + drop.copies)
    attributes.set(attribute, (attributes.get(attribute) ?? 0) + drop.copies)
    drop.records.sort(
      (a, b) => b.date.localeCompare(a.date) || b.count - a.count || a.user.uid - b.user.uid,
    )
  }
  const daily = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date))
  const tiers = Array.from(byScore, ([score, copies]) => ({
    score,
    copies,
    points: score * copies,
  })).sort((a, b) => b.score - a.score)
  const scores = players.map((row) => row.points)
  return {
    copies,
    repeats,
    reports,
    points,
    daily,
    players,
    drops: [...drops.values()],
    tiers,
    kinds: slices(kinds),
    attributes: slices(attributes),
    medianScore: median(scores),
  }
}
export type Summary = ReturnType<typeof analyze>
