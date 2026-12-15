import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { Link, Navigate, useNavigate } from "react-router-dom"
import { ArrowRight, Eye, EyeOff, KeyRound, UserRound } from "lucide-react"
import { api, ApiError, messageOf, post, saveTabToken, tabToken } from "./api"
import { clearDraft } from "./draft"
import type { Session, User } from "./model"
import { LoadState, Notice } from "./ui"

type Credentials = { name: string; psw: string }
type Account = Session & {
  signIn: (input: Credentials, register: boolean) => Promise<void>
  signOut: () => Promise<void>
  refresh: () => Promise<void>
  notice: string
}
const AccountContext = createContext<Account | null>(null)
export function useAccount() {
  return useContext(AccountContext)!
}

async function authenticate(input: Credentials, register: boolean) {
  const expected = await post<User>(register ? "/register" : "/login", input)
  const blocked = new ApiError(
    (register ? "账号已注册。" : "") + "当前窗口无法保留登录，请在独立窗口打开并允许本站使用 Cookie。",
    428,
  )
  const tabAvailable = saveTabToken(null)
  let session = await api<Session>("/session")
  if (!session.user) {
    // An embedded browser or reverse proxy may discard Set-Cookie. Try a
    // shorter, explicitly tab-scoped login. Never repeat a registration.
    if (!tabAvailable) throw blocked
    const tab = await post<{ tab_token?: string }>("/login", { ...input, mode: "tab" })
    if (!tab.tab_token || !saveTabToken(tab.tab_token)) throw blocked
    session = await api<Session>("/session")
    if (!session.user) {
      saveTabToken(null)
      throw blocked
    }
  }
  if (session.user.uid !== expected.uid || session.user.name !== expected.name)
    throw new ApiError("浏览器已切换账号，请刷新后核对当前选手。", 409)
  return session
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>()
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const activeUser = useRef<User | null>(null)
  const changing = useRef(false)
  const pending = useRef<AbortController | null>(null)
  const channel = useRef<BroadcastChannel | null>(null)
  const refresh = useCallback(async () => {
    if (changing.current) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const token = tabToken()
    try {
      const current = await api<Session>("/session", { signal: controller.signal })
      if (controller.signal.aborted) return
      if (!current.user && token && token === tabToken()) saveTabToken(null)
      const previous = activeUser.current
      if (!current.user || (previous && previous.uid !== current.user.uid)) clearDraft()
      activeUser.current = current.user
      setSession(current)
      setError("")
      if (current.user) setNotice("")
      else if (previous) setNotice("登录已失效，请重新登录")
    } catch (err) {
      // A transient failure while returning to a tab must not sign someone out.
      if (!controller.signal.aborted) setError(messageOf(err))
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.removeItem("dogkingCredential")
      localStorage.removeItem("uid")
    } catch {
      /* Cookies and the app can still work without localStorage. */
    }
    const sync = () => {
      if (document.visibilityState === "visible") void refresh()
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void refresh()
    }
    try {
      const bus = new BroadcastChannel("dogking-account")
      bus.onmessage = () => void refresh()
      channel.current = bus
    } catch {
      /* Restricted frames also revalidate on return. */
    }
    void refresh()
    window.addEventListener("pageshow", restore)
    window.addEventListener("focus", sync)
    document.addEventListener("visibilitychange", sync)
    return () => {
      pending.current?.abort()
      channel.current?.close()
      channel.current = null
      window.removeEventListener("pageshow", restore)
      window.removeEventListener("focus", sync)
      document.removeEventListener("visibilitychange", sync)
    }
  }, [refresh])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(""), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function signIn(input: Credentials, register: boolean) {
    if (changing.current) throw new ApiError("正在切换账号，请稍候。", 409)
    changing.current = true
    pending.current?.abort()
    try {
      const next = await authenticate(input, register)
      clearDraft()
      activeUser.current = next.user
      setSession(next)
      setNotice("")
      channel.current?.postMessage("changed")
    } finally {
      changing.current = false
    }
  }

  async function signOut() {
    if (changing.current) return
    changing.current = true
    pending.current?.abort()
    try {
      await post("/logout")
      saveTabToken(null)
      clearDraft()
      activeUser.current = null
      setSession((prev) => (prev ? { ...prev, user: null } : prev))
      setNotice("已退出登录")
      channel.current?.postMessage("changed")
    } finally {
      changing.current = false
    }
  }

  if (!session)
    return (
      <main className="container page">
        <LoadState error={error} retry={refresh} />
      </main>
    )
  return (
    <AccountContext.Provider value={{ ...session, signIn, signOut, refresh, notice }}>
      {children}
    </AccountContext.Provider>
  )
}

function Password({
  label,
  autoComplete = "current-password",
  name = "password",
}: {
  label: string
  name?: string
  autoComplete?: string
}) {
  const [visible, toggle] = useState(false)
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <div className="control">
        <KeyRound />
        <input
          id={name}
          type={visible ? "text" : "password"}
          name={name}
          required
          maxLength={128}
          placeholder={`请输入${label}`}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          className="icon-button"
          aria-label={(visible ? "隐藏" : "显示") + label}
          onClick={() => toggle(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  )
}

export function AuthPage({ register = false }: { register?: boolean }) {
  const { user, signIn } = useAccount()
  const [error, setError] = useState("")
  const [blocked, setBlocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const title = register ? "注册参赛" : "登录报分"

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBlocked(false)
    const values = new FormData(event.currentTarget)
    const name = String(values.get("name")).trim()
    const psw = String(values.get("password"))
    if (!name || !psw.trim()) return setError("请输入用户名和密码")
    if (register && psw !== values.get("confirm")) return setError("两次输入的密码不一致")
    setBusy(true)
    setError("")
    try {
      await signIn({ name, psw }, register)
      navigate("/Update", { replace: true })
    } catch (err) {
      setError(messageOf(err))
      setBlocked(err instanceof ApiError && err.status === 428)
    } finally {
      setBusy(false)
    }
  }

  if (user) return <Navigate to="/Update" replace />
  return (
    <main className="container auth page">
      <form className="panel form-panel" onSubmit={submit}>
        <h1>{title}</h1>
        <div className="field">
          <label htmlFor="name">用户名</label>
          <div className="control">
            <UserRound />
            <input
              id="name"
              name="name"
              autoComplete="username"
              placeholder={register ? "最多 10 个字符" : "请输入用户名"}
              required
              maxLength={register ? 10 : 80}
            />
          </div>
        </div>
        <Password label="密码" autoComplete={register ? "new-password" : "current-password"} />
        {register && <Password name="confirm" label="确认密码" autoComplete="new-password" />}
        <Notice error={error} />
        {blocked && (
          <a href="/Update" target="_blank" rel="noopener noreferrer">
            在独立窗口打开报分
          </a>
        )}
        <button disabled={busy} className="primary wide" type="submit">
          {busy ? "请稍候…" : register ? "注册并报分" : "登录"}
          <ArrowRight />
        </button>
        <p className="centered">
          {register ? "已有账号？" : "首次参赛？"}{" "}
          <Link to={register ? "/Update" : "/register"}>{register ? "返回登录" : "注册账号"}</Link>
        </p>
      </form>
      <img className="auth-art" src="/art/lyria.webp" alt="" />
    </main>
  )
}
