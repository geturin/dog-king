import { useCallback, useMemo, useState, type ReactNode } from "react"
import { Check, ChevronUp, Minus, Plus, Trash2, X } from "lucide-react"
import { Link } from "react-router-dom"
import { ApiError, messageOf, post, useResource } from "./api"
import { useAccount } from "./auth"
import { clearDraft, restoreDraft, saveDraft } from "./draft"
import { Catalog } from "./Catalog"
import {
  countItems,
  dateText,
  itemFor,
  setTier,
  splitIds,
  type Entry,
  type RecordsByDate,
  type User,
} from "./model"
import { Confirm, LoadState, Notice, Picture } from "./ui"

type PickerProps = {
  items: Entry[]
  ids: string[]
  change: (ids: string[]) => void
  onSave: () => void
  label: string
  status?: ReactNode
  unique?: boolean
  busy: boolean
  readOnly?: boolean
  error: string
  success: string
}

export function Picker({
  items,
  ids,
  change,
  onSave,
  label,
  status,
  unique = false,
  busy,
  readOnly = false,
  error,
  success,
}: PickerProps) {
  const [expanded, expand] = useState(false)
  const [clearing, setClearing] = useState(false)
  const map = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const counts = useMemo(() => new Map(countItems(ids)), [ids])
  const total = ids.reduce((sum, id) => sum + (map.get(id)?.score || 0), 0)
  const hasMissing = ids.some((id) => !map.has(id))
  const choose = useCallback(
    (id: string) => {
      change(unique && ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id])
    },
    [change, ids, unique],
  )
  function remove(id: string) {
    const i = ids.lastIndexOf(id)
    change(ids.filter((_, index) => i !== index))
  }
  const locked = busy || readOnly

  return (
    <div className="picker-grid">
      <Catalog items={items} counts={counts} onChoose={choose} disabled={locked} unique={unique} />
      <aside className={`panel cart ${expanded ? "expanded" : ""}`} aria-label="已选道具">
        <div className="cart-heading">
          <h2>已选道具</h2>
          <span className="selection-count">{ids.length} 件</span>
          {ids.length > 0 && !readOnly && (
            <button className="text-action" disabled={busy} onClick={() => setClearing(true)}>
              <Trash2 />
              清空
            </button>
          )}
        </div>
        <div className="cart-scroll">
          {!ids.length && (
            <div className="no-picks">
              {readOnly
                ? "当日没有道具"
                : unique
                  ? "从图鉴选择要加入这个分值的道具"
                  : "点击图鉴中的道具加入报分"}
            </div>
          )}
          {[...counts].reverse().map(([id, count]) => {
            const item = itemFor(map, id)
            return (
              <div className="cart-row" key={id}>
                <Picture item={item} />
                <div className="cart-info">
                  <strong>{item.name}</strong>
                  <small>
                    {unique ? "当前 " : ""}
                    {item.score} 分
                  </small>
                </div>
                {readOnly ? (
                  <span>× {count}</span>
                ) : unique ? (
                  <button
                    aria-label={"移除" + item.name}
                    className="icon-button"
                    disabled={busy}
                    onClick={() => remove(id)}
                  >
                    <X />
                  </button>
                ) : (
                  <div className="stepper">
                    <button
                      aria-label={"减去一件" + item.name}
                      disabled={busy}
                      onClick={() => remove(id)}
                    >
                      <Minus />
                    </button>
                    <span>{count}</span>
                    <button
                      aria-label={"增加一件" + item.name}
                      disabled={busy || !map.has(id)}
                      onClick={() => choose(id)}
                    >
                      <Plus />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {status}
        {hasMissing && !readOnly && (
          <Notice error="部分道具已不在图鉴内，请联系管理员或移除后再保存。" />
        )}
        <Notice error={error} message={success} />
        <div className="cart-bottom">
          <button
            type="button"
            className="cart-toggle"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            已选 {ids.length} 件 <ChevronUp />
          </button>
          {!unique && (
            <div className="cart-total">
              <span>合计</span>
              <strong>{total} 分</strong>
            </div>
          )}
          {!readOnly && (
            <button className="primary" disabled={busy || hasMissing} onClick={onSave}>
              <Check />
              {busy ? "保存中…" : label}
            </button>
          )}
        </div>
        {clearing && (
          <Confirm
            title="清空已选道具？"
            confirmText="清空"
            danger
            onClose={() => setClearing(false)}
            onConfirm={() => {
              setClearing(false)
              change([])
            }}
          >
            清空后需再次提交才会更新记录。
          </Confirm>
        )}
      </aside>
    </div>
  )
}

function Report({
  user,
  items,
  records,
  allowed,
  refresh,
}: {
  user: User
  items: Entry[]
  records: RecordsByDate
  allowed: string
  refresh: () => void
}) {
  const { refresh: refreshSession } = useAccount()
  const [date, setDate] = useState(allowed)
  const [saved, setSaved] = useState(records)
  const [restored, setRestored] = useState(() => restoreDraft(user.uid, allowed, records[allowed]))
  const [ids, setIds] = useState(() => restored ?? splitIds(records[allowed]))
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const [expired, setExpired] = useState(false)
  const [stale, setStale] = useState(false)
  const readOnly = date !== allowed
  const submitted = Object.hasOwn(saved, allowed)
  const previous = saved[allowed] ?? null
  const dirty = ids.join(",") !== (previous ?? "")
  const update = useCallback(
    (next: string[]) => {
      saveDraft({ uid: user.uid, date: allowed, previous, value: next.join(",") })
      setRestored(null)
      setIds(next)
      setError("")
      setSuccess("")
    },
    [user.uid, allowed, previous],
  )

  async function save() {
    if (busy || readOnly) return
    setConfirm(false)
    setBusy(true)
    setSuccess("")
    setError("")
    try {
      const result = await post<RecordsByDate>("/updateUserScore/", {
        uid: user.uid,
        date,
        previous,
        value: ids.join(","),
      })
      clearDraft()
      setRestored(null)
      setSaved(result)
      setIds(splitIds(result[date]))
      setSuccess("报分已保存")
    } catch (err) {
      setError(messageOf(err))
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setExpired(true)
        await refreshSession()
      }
      setStale(err instanceof ApiError && err.status === 409)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="page-title split-title">
        <div>
          <h1>我的报分</h1>
          <p>
            {user.name} · {dateText(allowed, false)}
            {submitted ? " 已报分" : " 待报分"}
            {!readOnly && dirty && (restored ? " · 已恢复未提交的草稿" : " · 修改未提交")}
          </p>
        </div>
        <div className="date-actions">
          {readOnly && (
            <button className="text-action" onClick={() => setDate(allowed)}>
              回到计分日
            </button>
          )}
          <label>
            报分日期
            <input
              type="date"
              aria-label="报分日期"
              disabled={busy}
              value={date}
              onChange={(e) => {
                if (e.target.value) {
                  setDate(e.target.value)
                  setSuccess("")
                }
              }}
            />
          </label>
        </div>
      </div>
      <Picker
        items={items}
        ids={readOnly ? splitIds(saved[date]) : ids}
        busy={busy}
        change={update}
        error={error}
        success={success}
        onSave={() => (ids.length === 0 || submitted ? setConfirm(true) : save())}
        label={submitted ? "更新报分" : "提交报分"}
        readOnly={readOnly}
        status={
          readOnly ? (
            <p className="cart-note">仅可修改 {dateText(allowed, false)} 的报分</p>
          ) : expired ? (
            <button className="text-action" onClick={refreshSession}>
              重新登录
            </button>
          ) : stale ? (
            <button className="text-action" onClick={refresh}>
              重新加载
            </button>
          ) : restored && dirty ? (
            <button className="text-action" onClick={() => update(splitIds(saved[allowed]))}>
              放弃草稿
            </button>
          ) : success ? (
            <Link className="text-action cart-success-link" to="/leaderboard">
              查看排行榜
            </Link>
          ) : null
        }
      />
      {confirm && (
        <Confirm
          title={ids.length ? "更新当天报分？" : "确认当日零抽？"}
          onClose={() => setConfirm(false)}
          onConfirm={save}
          confirmText="确认提交"
        >
          {dateText(date)} 将记录 {ids.length} 件道具，
          {submitted ? "覆盖这一天原有的报分。" : "计为已报分。"}
        </Confirm>
      )}
    </>
  )
}

export function ReportPage({ user }: { user: User }) {
  const items = useResource<Entry[]>("/getAllItems")
  const times = useResource<{ id: number; date: string }[]>("/getadtimes")
  const records = useResource<RecordsByDate>("/getuUserScoreGroupByDate?uid=" + user.uid)
  const refresh = () => {
    items.retry()
    times.retry()
    records.retry()
  }
  const allowed = times.data?.find((row) => row.id === 1)?.date
  return (
    <main className="container page picker-page">
      {items.data && allowed && records.data ? (
        <Report
          user={user}
          items={items.data}
          allowed={allowed}
          records={records.data}
          refresh={refresh}
        />
      ) : (
        <LoadState error={items.error || times.error || records.error} retry={refresh} />
      )}
    </main>
  )
}

export function TierEditor({ initial }: { initial: Entry[] }) {
  const [items, setItems] = useState(initial)
  const [tier, setScore] = useState(15)
  const [input, setInput] = useState("15")
  const [draft, setDraft] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<"switch" | "save" | null>(null)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const scores = [...new Set([15, ...items.map((item) => item.override).filter(Boolean)])].sort(
    (a, b) => a - b,
  )
  const ids = draft ?? items.filter((item) => item.override === tier).map((item) => item.id)
  const moves = items.filter(
    (item) => item.override && item.override !== tier && ids.includes(item.id),
  ).length
  const update = useCallback((next: string[]) => {
    setDraft(next)
    setSuccess("")
    setError("")
  }, [])
  function switchScore() {
    setScore(Number(input))
    setDraft(null)
    setConfirm(null)
    setError("")
    setSuccess("")
  }
  async function save() {
    setConfirm(null)
    setBusy(true)
    setError("")
    setSuccess("")
    try {
      await post("/scoreUpdate/", { key: tier, value: ids.join(",") })
      setItems(setTier(items, tier, ids))
      setDraft(null)
      setSuccess(`已保存 ${tier} 分档，共 ${ids.length} 件`)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <form
        className="tier-control"
        onSubmit={(event) => {
          event.preventDefault()
          if (Number(input) !== tier) {
            if (draft) setConfirm("switch")
            else switchScore()
          }
        }}
      >
        <label>
          道具分值
          <input
            type="number"
            min={1}
            max={99999}
            required
            value={input}
            list="scores"
            onChange={(e) => setInput(e.target.value)}
            disabled={busy}
          />
        </label>
        <datalist id="scores">
          {scores.map((score) => (
            <option key={score} value={score} />
          ))}
        </datalist>
        <button className="secondary" disabled={busy || Number(input) === tier}>
          切换分档
        </button>
        <p>默认武器 3 分，召唤石 1 分，自定义道具 0 分。</p>
      </form>
      <Picker
        unique
        items={items}
        ids={ids}
        busy={busy}
        change={update}
        error={error}
        success={success}
        label={`保存 ${tier} 分档`}
        onSave={() => setConfirm("save")}
        status={
          <p className="cart-note">
            正在编辑 {tier} 分档{moves ? `，${moves} 件将从其他分档移入` : ""}
          </p>
        }
      />
      {confirm === "switch" && (
        <Confirm
          title="放弃未保存的修改？"
          onClose={() => setConfirm(null)}
          onConfirm={switchScore}
          confirmText="切换分档"
        >
          切换到 {input} 分档后，本次选择会被清除。
        </Confirm>
      )}
      {confirm === "save" && (
        <Confirm
          title={`更新 ${tier} 分档？`}
          onClose={() => setConfirm(null)}
          onConfirm={save}
          confirmText="保存分值"
        >
          {ids.length ? `将 ${ids.length} 件道具设为 ${tier} 分。` : "此分档将被清空。"}
          移出的道具恢复默认分值，本期积分将重新计算。
        </Confirm>
      )}
    </>
  )
}
