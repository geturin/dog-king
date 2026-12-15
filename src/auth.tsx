import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react"
import { Link, Navigate, useNavigate } from "react-router-dom"
import { ArrowRight, Eye, EyeOff, KeyRound, UserRound } from "lucide-react"
import { messageOf, post, useResource } from "./api"
import type { Session, User } from "./model"
import { LoadState, Notice } from "./ui"

type Account = Session & {
  setUser: (user: User | null) => void
  admin: string | null
  setAdmin: (value: string | null) => void
}
const AccountContext = createContext<Account | null>(null)
export function useAccount() {
  return useContext(AccountContext)!
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const session = useResource<Session>("/session")
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [admin, setAdmin] = useState<string | null>(null)
  useEffect(() => {
    try {
      // Remove reversible credentials written by the previous version.
      localStorage.removeItem("dogkingCredential")
      localStorage.removeItem("uid")
    } catch {
      /* Storage can be disabled. Authentication uses a cookie. */
    }
  }, [])
  if (!session.data)
    return (
      <main className="container page">
        <LoadState {...session} />
      </main>
    )
  return (
    <AccountContext.Provider
      value={{
        ...session.data,
        user: user === undefined ? session.data.user : user,
        setUser,
        admin: session.data.admin_required ? admin : "",
        setAdmin,
      }}
    >
      {children}
    </AccountContext.Provider>
  )
}

export function Password({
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
  const { user, setUser } = useAccount()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const title = register ? "注册参赛" : "登录报分"

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const name = String(values.get("name")).trim()
    const psw = String(values.get("password"))
    if (!name || !psw.trim()) return setError("请输入用户名和密码")
    if (register && psw !== values.get("confirm")) return setError("两次输入的密码不一致")
    setBusy(true)
    setError("")
    try {
      const account = await post<User>(register ? "/register" : "/login", { name, psw })
      setUser(account)
      navigate("/Update", { replace: true })
    } catch (err) {
      setError(messageOf(err))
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
        <button disabled={busy} className="primary wide" type="submit">
          {busy ? "请稍候…" : register ? "注册并报分" : "登录"}
          <ArrowRight />
        </button>
        <p className="centered">
          {register ? "已有账号？" : "首次参赛？"}{" "}
          <Link to={register ? "/Update" : "/register"}>{register ? "返回登录" : "注册账号"}</Link>
        </p>
      </form>
      <img className="auth-art" src="/art/champion.webp" alt="" />
    </main>
  )
}
