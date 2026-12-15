import { useEffect, useRef, useState, type FormEvent } from "react"
import { Link } from "react-router-dom"
import {
  CalendarDays,
  CloudDownload,
  LockKeyhole,
  RefreshCw,
  Trash2,
  Upload,
  UsersRound,
} from "lucide-react"
import { api, messageOf, post, useResource } from "./api"
import { Password, useAccount } from "./auth"
import { dateText, type Entry, type Pending, type SyncStatus } from "./model"
import { TierEditor } from "./picker"
import { Avatar, Confirm, LoadState, Notice, Picture } from "./ui"

function Unlock() {
  const { setAdmin } = useAccount()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const key = String(new FormData(event.currentTarget).get("password"))
    setBusy(true)
    try {
      await api("/pending", { admin: key })
      setAdmin(key)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="container page unlock">
      <form className="panel form-panel" onSubmit={submit}>
        <h1>赛事管理</h1>
        <Password label="管理口令" />
        <Notice error={error} />
        <button className="primary wide" disabled={busy}>
          <LockKeyhole />
          {busy ? "正在验证…" : "进入管理"}
        </button>
      </form>
    </main>
  )
}

function DateSetting({
  id,
  initial,
  admin,
  onSaved,
}: {
  id: 1 | 2
  initial: string
  admin: string
  onSaved?: () => void
}) {
  const title = id === 1 ? "计分日期" : "开分日期"
  const [value, setValue] = useState(initial)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const confirmed = useRef(initial)
  const queue = useRef(Promise.resolve())
  const revision = useRef(0)

  function change(day: string) {
    setValue(day)
    setError("")
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      setStatus("")
      return
    }
    const version = ++revision.current
    setStatus("正在保存…")
    // One queue per field. A later edit to this date must win even when the
    // network is slow. Never send the other administrator setting with it.
    queue.current = queue.current.then(async () => {
      try {
        const saved = await post<{ id: number; new_date: string }>(
          "/updateAdTime/?id=" + id + "&date=" + day,
          undefined,
          admin,
        )
        confirmed.current = saved.new_date
        if (version === revision.current) {
          setValue(saved.new_date)
          setStatus(title + "已保存")
        }
      } catch (err) {
        if (version === revision.current) {
          setError(title + "未保存，" + messageOf(err))
          setStatus("")
          setValue(confirmed.current)
        }
      } finally {
        if (version === revision.current) onSaved?.()
      }
    })
  }
  return (
    <div className="field">
      <div className="date-label">
        <label htmlFor={"date" + id}>{title}</label>
        <small role="status">{status}</small>
      </div>
      <input
        type="date"
        id={"date" + id}
        required
        max="9999-12-31"
        value={value}
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          if (!value) setValue(confirmed.current)
        }}
      />
      <small>
        {id === 1 ? "选手只能提交或修改这一天的报分。" : "排行榜和公开明细统计到这一天，包含当天。"}
      </small>
      <Notice error={error} />
    </div>
  )
}

function Dates({ admin }: { admin: string }) {
  const times = useResource<{ id: number; date: string }[]>("/getadtimes")
  const pending = useResource<Pending>("/pending", admin)
  const info = pending.data
  const score = times.data?.find((row) => row.id === 1)?.date
  const open = times.data?.find((row) => row.id === 2)?.date

  return (
    <div className="management-grid">
      <section className="panel settings-form">
        <h2>
          <CalendarDays className="blue-icon" />
          日期管理
        </h2>
        {score && open ? (
          <>
            <DateSetting id={1} admin={admin} initial={score} onSaved={pending.retry} />
            <DateSetting id={2} admin={admin} initial={open} />
            <small>选择日期后自动保存，两项可分别调整。</small>
          </>
        ) : (
          <LoadState {...times} />
        )}
      </section>
      <section className="panel pending">
        <div className="panel-top">
          <h2>
            <UsersRound className="blue-icon" />
            未报分名单
          </h2>
          <button className="icon-button" aria-label="刷新未报分名单" onClick={pending.retry}>
            <RefreshCw />
          </button>
        </div>
        {info ? (
          <>
            <p>
              {dateText(info.score_date)} · 已提交 {info.registered - info.missing.length} /{" "}
              {info.registered} 人
            </p>
            {info.missing.length ? (
              <ul>
                {info.missing.map((user) => (
                  <li key={user.uid}>
                    <Avatar uid={user.uid} />
                    {user.name}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="all-done">{info.registered ? "所有选手均已提交" : "还没有选手注册"}</p>
            )}
          </>
        ) : (
          <LoadState {...pending} />
        )}
      </section>
    </div>
  )
}

function Sync({ admin, items, reload }: { admin: string; items: Entry[]; reload: () => void }) {
  const [status, setStatus] = useState<SyncStatus>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const running = status?.state === "running"
  useEffect(() => {
    let ignore = false
    let timer: number
    async function poll() {
      try {
        const state = await api<SyncStatus>("/sync", { admin })
        if (ignore) return
        setStatus(state)
        if (state.state === "running") {
          timer = window.setTimeout(poll, 1500)
        } else if (running && state.state === "done") reload()
      } catch (err) {
        if (!ignore) setError(messageOf(err))
      }
    }
    poll()
    return () => {
      ignore = true
      window.clearTimeout(timer)
    }
  }, [admin, running, reload, attempt])

  async function start() {
    setError("")
    setBusy(true)
    try {
      const next = await post<SyncStatus>("/updateItem/", undefined, admin)
      setStatus(next)
      setAttempt((n) => n + 1)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }
  const count = items.filter((i) => i.dtype !== 2).length
  return (
    <section className="panel settings-form">
      <h2>
        <CloudDownload className="blue-icon" />
        同步图鉴
      </h2>
      <p>图鉴已有 {count} 件武器和召唤石。同步会保存图片，并保留手动分值和自定义道具。</p>
      {running && <progress value={status.completed} max={status.total || 1} />}
      <Notice
        error={error || (status?.state === "error" ? status.message : "")}
        message={
          status && status.state !== "idle"
            ? status.message +
              (running ? ` · ${status.completed} / ${status.total}` : "") +
              (status.failed ? `，${status.failed} 张图片未下载，请重试` : "")
            : ""
        }
      />
      {running && error ? (
        <button
          className="secondary"
          onClick={() => {
            setError("")
            setAttempt((n) => n + 1)
          }}
        >
          重新检查
        </button>
      ) : (
        <button className="primary" disabled={busy || running || (!status && !error)} onClick={start}>
          <RefreshCw className={running ? "spin" : ""} />
          {running ? "正在同步…" : "从 GameWith 同步"}
        </button>
      )}
    </section>
  )
}

function CustomItems({ admin, items, reload }: { admin: string; items: Entry[]; reload: () => void }) {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [deleting, remove] = useState<Entry>()
  const form = useRef<HTMLFormElement>(null)
  const [fileName, setFileName] = useState("")
  const custom = items.filter((item) => item.dtype === 2)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = String(data.get("name")).trim()
    data.delete("name")
    const file = data.get("file") as File
    if (!name) return setError("请输入道具名称")
    if (file.size > 5 * 1024 * 1024) return setError("图片不能超过 5 MB")
    setError("")
    setBusy(true)
    try {
      await post("/insertCustom/?name=" + encodeURIComponent(name), data, admin)
      form.current?.reset()
      setFileName("")
      reload()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }
  async function confirmDelete() {
    if (!deleting) return
    setBusy(true)
    remove(undefined)
    setError("")
    try {
      await post("/delCustom/?id=" + encodeURIComponent(deleting.id), undefined, admin)
      reload()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel custom">
      <form className="settings-form" onSubmit={save} ref={form}>
        <h2>
          <Upload className="blue-icon" />
          自定义道具
        </h2>
        <label className="field">
          道具名称
          <input name="name" placeholder="输入道具名称" maxLength={80} required />
        </label>
        <label className="field">
          上传图片
          <div className="file-picker">
            <span>选择图片</span>
            <span>{fileName || "尚未选择文件"}</span>
            <input
              aria-label="上传图片"
              type="file"
              name="file"
              required
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setFileName(e.target.files?.[0]?.name || "")}
            />
          </div>
          <small>支持 JPG、PNG、WebP，最大 5 MB。</small>
        </label>
        <button className="secondary" disabled={busy}>
          <Upload />
          添加道具
        </button>
        <Notice error={error} />
      </form>
      {custom.map((item) => (
        <div className="cart-row" key={item.id}>
          <Picture item={item} />
          <strong>{item.name}</strong>
          <span>{item.score} 分</span>
          <button
            className="icon-button"
            disabled={busy}
            aria-label={"删除" + item.name}
            onClick={() => remove(item)}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {deleting && (
        <Confirm
          title="删除自定义道具？"
          confirmText="删除"
          danger
          onClose={() => remove(undefined)}
          onConfirm={confirmDelete}
        >
          将移除「{deleting.name}」及其分值。已报分的道具无法删除。
        </Confirm>
      )}
    </section>
  )
}

function Inventory({ admin, tiers }: { admin: string; tiers: boolean }) {
  const items = useResource<Entry[]>("/getAllItems")
  if (!items.data) return <LoadState {...items} />
  if (tiers) return <TierEditor initial={items.data} admin={admin} />
  return (
    <div className="management-grid">
      <Sync items={items.data} admin={admin} reload={items.retry} />
      <CustomItems items={items.data} admin={admin} reload={items.retry} />
    </div>
  )
}

export function Management({ section }: { section: string }) {
  const { admin, admin_required, setAdmin } = useAccount()
  if (admin === null) return <Unlock />
  return (
    <main className={`container page ${section === "/item_score" ? "picker-page" : "narrow"}`}>
      <div className="page-title split-title">
        <h1>赛事管理</h1>
        {admin_required && (
          <button className="text-action" onClick={() => setAdmin(null)}>
            <LockKeyhole />
            退出管理
          </button>
        )}
      </div>
      <nav className="settings-nav" aria-label="管理页面">
        {[
          ["/date", "日期管理"],
          ["/item_score", "道具分值"],
          ["/items", "图鉴管理"],
        ].map(([href, title]) => (
          <Link key={href} to={href} aria-current={section === href ? "page" : undefined}>
            {title}
          </Link>
        ))}
      </nav>
      {section === "/date" ? (
        <Dates admin={admin} />
      ) : (
        <Inventory key={section} admin={admin} tiers={section === "/item_score"} />
      )}
    </main>
  )
}
