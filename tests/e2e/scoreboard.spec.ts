import { expect, test, type Page } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"

const empty = "http://127.0.0.1:3176"
const mobile = { width: 390, height: 844 }
let errors: string[]
test.beforeEach(async ({ page }) => {
  errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (url.hostname !== "127.0.0.1" && url.protocol !== "data:")
      errors.push("External request: " + url.hostname)
    if (url.searchParams.has("psw")) errors.push("Credentials in URL")
    if ("x-dogking-admin" in request.headers()) errors.push("Unexpected management credential")
  })
})
test.afterEach(() => expect(errors).toEqual([]))

async function checkWidth(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0)
}
async function visit(page: Page, url: string) {
  await page.goto(url)
  await expect(page.locator("main h1")).toBeVisible()
  await expect(page.locator(".load-state[role=status]")).toHaveCount(0)
}

test("home, legacy route, trend interactions, personal records and archived deep links", async ({
  page,
}) => {
  await visit(page, "/")
  await expect(page.locator(".rank-row")).toHaveCount(5)
  await expect(page.locator(".rank-row").first()).toContainText("90")
  await page.getByRole("button", { name: "每日", exact: true }).click()
  await page.getByRole("slider").focus()
  await page.keyboard.press("ArrowLeft")
  await expect(page.locator(".chart-tip")).toContainText("12月14日")
  await page.keyboard.press("Escape")
  await expect(page.locator(".chart-tip")).toHaveCount(0)
  await page.locator(".legend button").first().click()
  await expect(page.locator(".plot svg g")).toHaveCount(1)
  await page.locator(".legend button").first().click()
  await expect(page.locator(".plot svg g")).toHaveCount(5)
  await page.getByLabel("选择报分记录日期").selectOption("2026-12-10")
  await page.locator(".daily-row").first().click()
  await expect(page.locator("details[open] summary")).toContainText("12月10日")
  await page.locator("details[open] summary").click()
  await expect(page.locator("details[open]")).toHaveCount(0)
  await visit(page, "/leaderborad")
  await expect(page).toHaveURL(/\/leaderboard$/)
  await expect(page.locator(".ranking li")).toHaveCount(8)
  await page.locator(".rank-row").first().hover()
  await expect(page.locator(".rank-tip").first()).toBeVisible()
  await page.locator(".rank-row").first().click()
  await expect(page.locator("h1")).toHaveText("小麦布丁")
  await page.setViewportSize(mobile)
  await page.getByLabel("导航菜单").click()
  await page.getByRole("navigation", { name: "主导航" }).getByText("历史记录").click()
  await expect(page.locator(".season-row")).toHaveCount(3)
  await page.getByText("2026 夏季赛").click()
  await expect(page.locator(".page-title")).toContainText("只读")
  await expect(page.locator(".rank-row").first()).toContainText("103")
  await page.locator(".rank-row").first().click()
  await expect(page).toHaveURL(/uid=1&archive=/)
  await page.reload()
  await expect(page.locator("h1")).toHaveText("星野")
  await expect(page.locator(".total")).toContainText("103")
  await page.getByText("返回历史赛况").click()
  await expect(page.locator("h1")).toHaveText("2026 夏季赛")
  await visit(page, "/view?uid=missing")
  await expect(page.getByText("未找到该选手的公开记录")).toBeVisible()
})

test("mobile registration, repeated draws, date protection, replacing a report, session and logout", async ({
  page,
}) => {
  await page.setViewportSize(mobile)
  await visit(page, "/Update")
  await page.getByText("注册账号").click()
  const name = "比赛&新手"
  const psw = "中文+/&"
  await page.locator("#name").fill(name)
  await page.locator("#password").fill(psw)
  await page.locator("#confirm").fill("different")
  await page.getByText("注册并报分").click()
  await expect(page.getByRole("alert")).toContainText("不一致")
  await page.locator("#confirm").fill(psw)
  await page.locator("#confirm").press("Enter")
  await expect(page.locator("h1")).toHaveText("我的报分")
  await page.reload()
  await expect(page.locator("h1")).toHaveText("我的报分")
  const catalog = page.locator(".catalog")
  await catalog.getByRole("button", { name: "筛选", exact: true }).click()
  await catalog.getByRole("checkbox", { name: "火", exact: true }).check()
  await expect(page.locator(".tile")).toHaveCount(1)
  await catalog.getByText("重置筛选").click()
  await catalog.getByRole("button", { name: "召唤石", exact: true }).click()
  await expect(page.locator(".tile")).toHaveCount(1)
  await page.locator(".tile").click()
  await catalog.getByText("重置筛选").click()
  await page.getByLabel("搜索道具").fill("冬雪")
  await page.locator(".tile").click()
  await page.locator(".tile").click()
  await expect(page.locator(".cart-total")).toContainText("7 分")
  await page.locator(".cart-toggle").click()
  await page.getByLabel("减去一件冬雪").click()
  await expect(page.locator(".cart-total")).toContainText("4 分")
  await page.getByLabel("增加一件冬雪").click()
  await page.locator(".cart-toggle").click()
  await page.getByLabel("报分日期").fill("2026-12-14")
  await expect(page.getByText("提交报分")).toHaveCount(0)
  await page.getByText("回到计分日").click()
  await expect(page.locator(".cart-total")).toContainText("7 分")
  await page.getByText("提交报分").click()
  await expect(page.getByRole("status")).toHaveText("报分已保存")
  await page.reload()
  await expect(page.locator(".cart-total")).toContainText("7 分")
  await page.locator(".cart-toggle").click()
  await page.getByText("清空", { exact: true }).click()
  await page.getByRole("dialog").getByText("清空", { exact: true }).click()
  await page.getByText("更新报分").click()
  await page.getByText("确认提交").click()
  await expect(page.getByRole("status")).toHaveText("报分已保存")
  await page.reload()
  await expect(page.locator(".cart-total")).toContainText("0 分")
  await expect(page.locator(".page-title")).toContainText("已报分")
  await page.locator(".profile").click()
  await page.getByText("退出登录").click()
  await page.getByText("我要报分").click()
  await page.locator("#name").fill(name)
  await page.locator("#password").fill("wrong")
  await page.locator("#password").press("Enter")
  await expect(page.getByRole("alert")).toHaveText("用户名或密码错误")
  await page.locator("#password").fill(psw)
  await page.locator("#password").press("Enter")
  await expect(page.locator("h1")).toHaveText("我的报分")
  await checkWidth(page)
  expect(await page.evaluate(() => localStorage.getItem("dogkingCredential"))).toBeNull()
})

test("direct management of dates, custom items and score tiers without signing in", async ({ page }) => {
  await visit(page, empty + "/")
  await expect(page.getByText("暂无已公开的积分")).toBeVisible()
  await page.getByText("查看历史记录").click()
  await expect(page.getByText("还没有历史记录")).toBeVisible()
  await expect(page.locator('a[href="/date"],a[href="/item_score"],a[href="/items"]')).toHaveCount(0)
  await visit(page, empty + "/date")
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  await expect(page.getByText("还没有选手注册")).toBeVisible()
  await page.locator('input[type="date"]').first().fill("2026-03-02")
  await page.locator('input[type="date"]').last().fill("2026-03-01")
  await expect(page.getByText("计分日期已保存")).toBeVisible()
  await expect(page.getByText("开分日期已保存")).toBeVisible()
  await page.getByText("图鉴管理", { exact: true }).click()
  await page.getByLabel("道具名称").fill("彩虹&测试")
  await page.getByLabel("上传图片", { exact: true }).setInputFiles("public/art/champion.webp")
  await page.getByRole("button", { name: "添加道具" }).click()
  await expect(page.locator(".custom .cart-row")).toContainText("彩虹&测试")
  await expect(page.locator(".custom img")).toHaveAttribute(
    "src",
    /^\/dogking\/images\/[a-f0-9]{64}\.webp$/,
  )
  await page.getByText("道具分值", { exact: true }).click()
  await page.locator('input[type="number"]').fill("25")
  await page.getByText("切换分档").click()
  await page.locator(".tile").click()
  await page.getByText("保存 25 分档").click()
  await page.getByRole("button", { name: "保存分值" }).click()
  await expect(page.getByRole("status")).toContainText("已保存 25 分档")
  await page.getByText("图鉴管理", { exact: true }).click()
  await expect(page.locator(".custom .cart-row")).toContainText("25 分")
  await page.getByLabel("删除彩虹&测试").click()
  await page.getByRole("dialog").getByRole("button", { name: "删除" }).click()
  await expect(page.locator(".custom .cart-row")).toHaveCount(0)
  await page.getByText("日期管理").click()
  await expect(page.locator('input[type="date"]').first()).toHaveValue("2026-03-02")
  await page.reload()
  await expect(page.getByLabel("计分日期", { exact: true })).toHaveValue("2026-03-02")
  await expect(page.getByLabel("开分日期", { exact: true })).toHaveValue("2026-03-01")
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  await visit(page, empty + "/Update")
  await expect(page.getByRole("heading", { name: "登录报分" })).toBeVisible()
})

test("a failed request has a working retry and never falls back to live results", async ({ page }) => {
  await page.route(
    "**/dogking/history",
    (route) => route.fulfill({ status: 503, json: { detail: "模拟错误" } }),
    { times: 1 },
  )
  await visit(page, "/history")
  await expect(page.getByRole("alert")).toContainText("模拟错误")
  await page.getByText("重试").click()
  await expect(page.locator(".season-row")).toHaveCount(3)
  await page.goto("/history/missing")
  await expect(page.getByRole("alert")).toContainText("未找到这份历史记录")
  await expect(page.locator(".rank-row")).toHaveCount(0)
})

test("desktop and phone have no horizontal overflow or WCAG A/AA failures", async ({ page }) => {
  test.setTimeout(180000)
  const problems: string[] = []
  for (const path of [
    "/",
    "/history",
    "/leaderboard",
    "/view?uid=1",
    "/Update",
    "/register",
    "/date",
    "/items",
    "/item_score",
  ]) {
    await visit(page, path)
    for (const width of [1440, 960, 781, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await checkWidth(page)
      if (width !== 1440 && width !== 390) continue
      const scan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze()
      for (const violation of scan.violations)
        problems.push(
          [
            path,
            width,
            violation.id,
            violation.nodes[0]?.target,
            violation.nodes[0]?.failureSummary,
          ].join(" "),
        )
    }
  }
  expect(problems).toEqual([])
})

test("participant pages never link to administration, including the menu on mobile", async ({
  page,
}) => {
  for (const url of ["/", "/leaderboard", "/history", "/Update", "/register", "/view?uid=1"]) {
    await visit(page, url)
    await expect(page.locator('a[href="/date"],a[href="/item_score"],a[href="/items"]')).toHaveCount(0)
    await expect(page.getByText("赛事管理")).toHaveCount(0)
  }
  await page.setViewportSize(mobile)
  await visit(page, "/")
  await page.getByLabel("导航菜单").click()
  await expect(page.getByRole("navigation", { name: "主导航" })).toBeVisible()
  await expect(page.locator('a[href="/date"],a[href="/item_score"],a[href="/items"]')).toHaveCount(0)
})

test("independent autosave by date ID, stale admin tabs and delayed publication", async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await visit(page, "/date")
  await visit(other, "/date")
  const settings: string[] = []
  for (const tab of [page, other]) {
    tab.on("request", (request) => {
      const url = new URL(request.url())
      if (url.pathname.endsWith("/updateAdTime/")) settings.push(url.search)
    })
  }
  const score = page.getByLabel("计分日期", { exact: true })
  const open = other.getByLabel("开分日期", { exact: true })
  await score.fill("2026-12-16")
  await expect(page.getByText("计分日期已保存")).toBeVisible()
  await expect(page.locator(".pending")).toContainText("12月16日")
  await expect(page.locator(".pending")).toContainText("小麦布丁")
  await open.fill("2026-12-14")
  await expect(other.getByText("开分日期已保存")).toBeVisible()
  expect(settings).toEqual(["?id=1&date=2026-12-16", "?id=2&date=2026-12-14"])
  await visit(page, "/date")
  await expect(score).toHaveValue("2026-12-16")
  await expect(page.getByLabel("开分日期", { exact: true })).toHaveValue("2026-12-14")
  await visit(page, "/")
  await expect(page.locator(".match-copy")).toContainText("2026年12月16日")
  await expect(page.locator(".match-copy")).toContainText("开分至 12月14日")
  await expect(page.locator(".rank-row").first()).toContainText("77")
  await expect(page.locator(".daily select")).toHaveValue("2026-12-14")
  await page.locator(".rank-row").first().click()
  await expect(page.locator(".records")).not.toContainText("12月15日")
  await visit(page, "/date")
  await score.fill("2026-12-15")
  await expect(page.getByText("计分日期已保存")).toBeVisible()
  await open.fill("2026-12-15")
  await expect(other.getByText("开分日期已保存")).toBeVisible()
  await other.close()
})

test("a date saving failure rolls back only the failed field", async ({ page }) => {
  await visit(page, "/date")
  await page.route(
    "**/dogking/updateAdTime/**",
    (route) => route.fulfill({ status: 503, json: { detail: "保存失败" } }),
    { times: 1 },
  )
  const score = page.getByLabel("计分日期", { exact: true })
  const open = page.getByLabel("开分日期", { exact: true })
  const before = await score.inputValue()
  const opening = await open.inputValue()
  await score.fill("2026-12-30")
  await expect(page.getByRole("alert")).toContainText("计分日期未保存")
  await expect(score).toHaveValue(before)
  await expect(open).toHaveValue(opening)
})

test("a player can report before publication and an old tab cannot alter a closed day", async ({
  page,
  context,
}) => {
  const admin = await context.newPage()
  await visit(admin, "/date")
  const score = admin.getByLabel("计分日期", { exact: true })
  const open = admin.getByLabel("开分日期", { exact: true })
  const changeDate = async (id: 1 | 2, day: string) => {
    const saved = admin.waitForResponse(
      (res) => res.url().endsWith("updateAdTime/?id=" + id + "&date=" + day) && res.ok(),
    )
    await (id === 1 ? score : open).fill(day)
    await saved
  }
  await visit(page, "/Update")
  await page.locator("#name").fill("小麦布丁")
  await page.locator("#password").fill("demo")
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await expect(page.getByLabel("报分日期")).toHaveValue("2026-12-15")
  await changeDate(1, "2026-12-16")
  await page.getByText("更新报分").click()
  await page.getByText("确认提交").click()
  await expect(page.getByRole("alert")).toContainText("计分日期已变更")
  await page.getByText("重新加载").click()
  await expect(page.getByLabel("报分日期")).toHaveValue("2026-12-16")
  await page.locator(".tile").first().click()
  await page.getByText("提交报分").click()
  await expect(page.getByRole("status")).toContainText("报分已保存")
  await admin.getByLabel("刷新未报分名单").click()
  await expect(admin.locator(".pending")).toContainText("已提交 1 / ")
  await expect(admin.locator(".pending")).not.toContainText("小麦布丁")
  await visit(page, "/leaderboard")
  await expect(page.locator(".rank-row").first()).toContainText("90")
  await changeDate(2, "2026-12-16")
  await visit(page, "/leaderboard")
  await expect(page.locator(".rank-row").first()).toContainText("105")
  await changeDate(1, "2026-12-15")
  await changeDate(2, "2026-12-15")
  await admin.close()
})

test("the SPA handles deep links without claiming data files or missing API routes", async ({
  request,
}) => {
  for (const route of ["/", "/date", "/history/old", "/view?uid=1"]) {
    const page = await request.get(route)
    expect(page.ok()).toBeTruthy()
    expect(page.headers()["content-type"]).toContain("text/html")
  }
  for (const route of [
    "/.env",
    "/data/.admin-key",
    "/data/bk/",
    "/data/dogkingSQLite.db",
    "/dogking/images/catalog.json",
    "/dogking/missing",
  ]) {
    expect((await request.get(route)).status()).toBe(404)
  }
})
