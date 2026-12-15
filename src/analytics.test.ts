import { describe, expect, it } from "vitest"
import { analyze, analysisPath, matchesDrop, median, rankDrops } from "./analytics"
import type { Results } from "./model"

const first = "2026-12-09"
const last = "2026-12-10"
const data: Results = {
  open_date: last,
  score_date: "2026-12-11",
  start_date: first,
  last_date: last,
  items: [
    { id: "w", name: "晨星", score: 3, dtype: 0, img: "", element: 1 },
    { id: "s", name: "晨星", score: 1, dtype: 1, img: "", element: 2 },
    { id: "s2", name: "月光", score: 15, dtype: 1, img: "", element: 2 },
    { id: "custom", name: "特别奖", score: 0, dtype: 2, img: "" },
    { id: "unused", name: "未报出的道具", score: 3, dtype: 0, img: "" },
  ],
  users: [
    {
      uid: 1,
      name: "星野",
      total_score: 25,
      days: [
        { date: first, score: 7, ids: ["w", "w", "s"] },
        { date: last, score: 18, ids: ["w", "s2", "custom"] },
      ],
    },
    {
      uid: 2,
      name: "小麦",
      total_score: 4,
      days: [
        { date: first, score: 4, ids: ["s", "w", "missing"] },
        { date: last, score: 0, ids: [] },
      ],
    },
    { uid: 3, name: "青空", total_score: 0, days: [{ date: first, score: 0, ids: [] }] },
  ],
}
describe("drop statistics", () => {
  it("preserves copies, people, duplicates and recipient-day quantities independently", () => {
    const s = analyze(data)
    expect(s).toMatchObject({ copies: 9, repeats: 2, reports: 5, points: 29, medianScore: 4 })
    expect(s.drops).toHaveLength(5)
    expect(s.players[0]).toMatchObject({
      days: 2,
      copies: 6,
      distinct: 4,
      repeats: 2,
      points: 25,
      peak: 3,
    })
    const w = s.drops.find((d) => d.item.id === "w")!
    expect(w).toMatchObject({ copies: 4, recipients: 2, points: 12 })
    expect(w.records.map((r) => [r.date, r.user.uid, r.count])).toEqual([
      [last, 1, 1],
      [first, 1, 2],
      [first, 2, 1],
    ])
    expect(s.drops.reduce((sum, row) => sum + row.points, 0)).toBe(s.points)
    expect(s.drops.reduce((sum, row) => sum + row.copies - row.recipients, 0)).toBe(s.repeats)
  })
  it("groups by original IDs and retains missing, custom and zero-point items", () => {
    const s = analyze(data)
    expect(s.drops.filter((d) => d.item.name === "晨星")).toHaveLength(2)
    expect(s.kinds).toEqual([
      { name: "武器", copies: 4 },
      { name: "召唤石", copies: 3 },
      { name: "自定义", copies: 1 },
      { name: "未收录", copies: 1 },
    ])
    expect(s.attributes).toEqual([
      { name: "火", copies: 4 },
      { name: "水", copies: 3 },
      { name: "未标注", copies: 2 },
    ])
    expect(s.drops.find((d) => d.item.id === "missing")?.item.score).toBe(0)
    expect(s.tiers).toEqual([
      { score: 15, copies: 1, points: 15 },
      { score: 3, copies: 4, points: 12 },
      { score: 1, copies: 2, points: 2 },
      { score: 0, copies: 2, points: 0 },
    ])
    expect(s.tiers.reduce((sum, tier) => sum + tier.points, 0)).toBe(s.points)
  })
  it("filters both dimensions and recomputes the first copy in the selected scope", () => {
    const s = analyze(data, "1", last)
    expect(s).toMatchObject({ copies: 3, reports: 1, repeats: 0, medianScore: 18, points: 18 })
    expect(s.daily).toEqual([
      { date: first, copies: 3, people: 1, points: 7 },
      { date: last, copies: 3, people: 1, points: 18 },
    ])
    expect(s.drops.every((d) => d.records.every((r) => r.user.uid === 1 && r.date === last))).toBe(true)
    expect(analyze(data, "", last)).toMatchObject({ reports: 2, medianScore: 9, points: 18 })
    expect(analyze(data, "2", last)).toMatchObject({
      reports: 1,
      copies: 0,
      repeats: 0,
      points: 0,
      drops: [],
    })
  })
  it("breaks ties deterministically but preserves competition rank for each metric", () => {
    const { drops } = analyze(data)
    expect(rankDrops(drops, "recipients").map((r) => r.rank)).toEqual([1, 1, 3, 3, 3])
    expect(rankDrops(drops).map((r) => r.rank)).toEqual([1, 2, 3, 3, 3])
    expect(rankDrops(drops, "points")[0].item.id).toBe("s2")
    expect(rankDrops(drops)).toEqual(rankDrops([...drops].reverse()))
  })
  it("accepts full-width input and intersects item, type and element filters", () => {
    const { drops } = analyze(data)
    expect(drops.filter((d) => matchesDrop(d, "召唤石", "水", " Ｓ２ ")).map((d) => d.item.id)).toEqual([
      "s2",
    ])
    expect(drops.filter((d) => matchesDrop(d, "武器", "水", "晨星"))).toEqual([])
    expect(drops.filter((d) => matchesDrop(d, "", "未标注", ""))).toHaveLength(2)
  })
  it("keeps empty data and unrecognized filters empty", () => {
    for (const summary of [
      analyze({ ...data, users: [] }),
      analyze(data, "0"),
      analyze(data, "", "2020-01-01"),
    ]) {
      expect(summary).toMatchObject({
        players: [],
        copies: 0,
        points: 0,
        repeats: 0,
        drops: [],
        medianScore: 0,
      })
    }
    expect(median([6, 2, 5, 9])).toBe(5.5)
  })
  it("does not combine archives with identically numbered participants", () => {
    expect(analysisPath()).toBe("/analysis")
    expect(analysisPath("season1", { player: "1" })).toBe("/history/season1/analysis?player=1")
    expect(analysisPath(undefined, { item: "a/b&c" })).toBe("/analysis?item=a%2Fb%26c")
  })
})
