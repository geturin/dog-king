import { describe, expect, it } from "vitest"
import {
  chartDates,
  countItems,
  dateSpan,
  detailPath,
  rankOf,
  resultsPath,
  series,
  setTier,
  splitIds,
  type Entry,
  type Player,
  type Results,
} from "./model"
import { pictureUrl } from "./api"

const player: Player = {
  uid: 1,
  name: "阿空",
  total_score: 5,
  days: [
    { date: "2024-02-28", score: 2, ids: ["s", "s"] },
    { date: "2024-03-01", score: 3, ids: ["w"] },
  ],
}
const data: Results = {
  users: [player],
  items: [],
  score_date: "2024-03-03",
  open_date: "2024-03-02",
  start_date: "2024-02-28",
  last_date: "2024-03-01",
}

describe("published standings", () => {
  it("fills the leap day and respects the opening cutoff", () => {
    const days = chartDates(data)
    expect(days).toEqual(["2024-02-28", "2024-02-29", "2024-03-01", "2024-03-02"])
    expect(series(player, days, true).map((d) => d.score)).toEqual([2, 2, 5, 5])
    expect(series(player, days, false).map((d) => d.score)).toEqual([2, 0, 3, 0])
    expect(chartDates({ ...data, start_date: null })).toEqual([])
    expect(chartDates({ ...data, open_date: "2024-02-01" })).toEqual([])
  })
  it("avoids generating years of empty days", () => {
    expect(chartDates({ ...data, open_date: "2040-01-01" })).toEqual(["2024-02-28", "2024-03-01"])
  })
  it("preserves the event key in detail links and never defaults invalid archive IDs to live", () => {
    expect(detailPath(player, { id: "archive1", title: "冬季" }, "2024-03-01")).toBe(
      "/view?uid=1&archive=archive1&date=2024-03-01",
    )
    expect(resultsPath("")).toBe("/results?archive=")
    expect(resultsPath(null)).toBe("/results")
    expect(resultsPath("#/??")).toBe("/results?archive=%23%2F%3F%3F")
  })
  it("gives tied totals the same place", () => {
    const tied = { ...player, uid: 2 }
    const other = { ...player, uid: 3, total_score: 4 }
    const users = [player, tied, other]
    expect(users.map((user) => rankOf(users, user))).toEqual([1, 1, 3])
  })
  it("formats dates in the same month and across years", () => {
    expect(dateSpan("2026-12-01", "2026-12-20")).toBe("2026年12月1日 至 20日")
    expect(dateSpan("2025-12-30", "2026-01-01")).toBe("2025年12月30日 至 2026年1月1日")
  })
})

describe("catalog and reporting", () => {
  it("counts duplicates but an empty submission has no placeholder draw", () => {
    expect(countItems(splitIds("w,s,w,"))).toEqual([
      ["w", 2],
      ["s", 1],
    ])
    expect(splitIds("")).toEqual([])
  })
  it("keeps unrelated scores and restores defaults for removed items", () => {
    const input: Entry[] = [0, 1, 2, 0, 1].map((dtype, index) => ({
      id: String(index),
      name: String(index),
      dtype,
      img: "",
      details: {},
      override: index < 3 ? 15 : 10,
      score: index < 3 ? 15 : 10,
    }))
    expect(setTier(input, 15, ["3"]).map((item) => item.score)).toEqual([3, 1, 0, 15, 10])
  })
  it("only renders validated local image paths", () => {
    const path = "/dogking/images/" + "a".repeat(64) + ".jpg"
    expect(pictureUrl(path)).toBe(path)
    for (const other of [
      "https://example.com/avatar.jpg",
      "//other.site",
      "/dogking/images/secret",
      "../data.db",
    ]) {
      expect(pictureUrl(other)).toBe("/dogking/images/unknown.svg")
    }
  })
})
