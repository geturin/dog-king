import { StrictMode, useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom"
import { LogOut, Menu, UserRound, X } from "lucide-react"
import "@fontsource-variable/space-grotesk"
import "@fontsource-variable/noto-sans-sc"
import { messageOf } from "./api"
import { AccountProvider, AuthPage, useAccount } from "./auth"
import { Avatar, Empty, Notice } from "./ui"
import { HistoryPage } from "./History"
import { BoardPage, PlayerPage } from "./standings"
import { ReportPage } from "./picker"
import { AnalysisPage } from "./Analysis"
import { Management } from "./management"
import "./styles.css"
import "./board.css"
import "./workspace.css"
import "./analysis.css"

const pages = [
  { path: "/", label: "首页" },
  { path: "/Update", label: "报分" },
  { path: "/leaderboard", label: "排行榜" },
  { path: "/analysis", label: "出货分析" },
  { path: "/history", label: "历史记录" },
]
// Management is direct-URL only. Never add these paths to participant navigation.
const adminRoutes = ["/date", "/item_score", "/items"]
function sectionPath(pathname: string, search: string) {
  const path = pathname.toLowerCase().replace(/\/+$/, "") || "/"
  if (path === "/view") return new URLSearchParams(search).has("archive") ? "/history" : "/leaderboard"
  if (path === "/register") return "/update"
  if (path.endsWith("/analysis")) return "/analysis"
  if (path.startsWith("/history/")) return "/history"
  return path
}

function Header({ section }: { section: string }) {
  const { user, signOut, notice } = useAccount()
  const navigate = useNavigate()
  const [menu, setMenu] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState("")
  const location = useLocation()
  const path = location.pathname.toLowerCase().replace(/\/+$/, "") || "/"
  const signedIn = Boolean(user)
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    setMenu(false)
    setError("")
  }, [location])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [path])
  useEffect(() => {
    // Logging in, expiring and switching accounts all keep the same /Update URL.
    let title = document.querySelector("main h1")?.textContent
    if (path === "/update") title = signedIn ? "我的报分" : "登录报分"
    if (path === "/view") title = "个人明细"
    document.title = title ? title + " · 狗王赛" : "狗王赛"
  }, [path, signedIn])
  useEffect(() => {
    if (!menu) return
    function close(e: Event) {
      if (!ref.current?.contains(e.target as Node)) setMenu(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setMenu(false)
    }
    document.addEventListener("pointerdown", close)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", close)
      document.removeEventListener("keydown", escape)
    }
  }, [menu])

  async function logout() {
    if (leaving) return
    setError("")
    setLeaving(true)
    try {
      await signOut()
      navigate("/", { replace: true })
    } catch (e) {
      setError("退出未完成，" + messageOf(e))
    } finally {
      setLeaving(false)
    }
  }
  return (
    <header ref={ref} className="site-header">
      <div className="container nav-inner">
        <Link className="brand" to="/">
          <span aria-hidden="true" className="brand-mark" />
          狗王赛
        </Link>
        <nav className={menu ? "page-links opened" : "page-links"} aria-label="主导航">
          {pages.map((link) => {
            const current = section === link.path.toLowerCase()
            return (
              <Link key={link.path} to={link.path} aria-current={current ? "page" : undefined}>
                {link.label}
              </Link>
            )
          })}
        </nav>
        <div className="nav-right">
          {user ? (
            <div className="account-wrap">
              <Link
                className="profile"
                to="/Update"
                aria-label={user.name + "，我的报分"}
                title={user.name + " · 我的报分"}
              >
                <Avatar uid={user.uid} />
                <span>{user.name}</span>
              </Link>
              <button className="logout" type="button" onClick={logout} disabled={leaving}>
                <LogOut aria-hidden="true" />
                {leaving ? "正在退出" : "退出登录"}
              </button>
            </div>
          ) : (
            <Link className="login-link" to="/Update">
              <UserRound />
              登录
            </Link>
          )}
          <button
            className="icon-button menu-toggle"
            aria-label="导航菜单"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </div>
      {(error || notice) && (
        <div className="container account-notice">
          <Notice error={error} message={notice} />
        </div>
      )}
    </header>
  )
}

function App() {
  const { user, demo } = useAccount()
  const { pathname, search } = useLocation()
  const section = sectionPath(pathname, search)
  return (
    <div className="app" data-section={section}>
      <Header section={section} />
      <Routes>
        <Route path="/" element={<BoardPage home />} />
        <Route path="/leaderboard" element={<BoardPage />} />
        <Route path="/leaderborad" element={<Navigate to="/leaderboard" replace />} />
        <Route path="/analysis" element={<AnalysisPage />} />
        <Route path="/history/:archive/analysis" element={<AnalysisPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/history/:archive" element={<BoardPage />} />
        <Route path="/view" element={<PlayerPage />} />
        <Route
          path="/Update"
          element={user ? <ReportPage key={user.uid} user={user} /> : <AuthPage key="login" />}
        />
        <Route path="/register" element={<AuthPage key="register" register />} />
        {adminRoutes.map((path) => (
          <Route key={path} path={path} element={<Management section={path} />} />
        ))}
        <Route
          path="*"
          element={
            <main className="container page">
              <Empty title="找不到这个页面">
                <Link to="/">返回首页</Link>
              </Empty>
            </main>
          }
        />
      </Routes>
      <footer className="container site-footer">
        <span>{demo ? "狗王赛 · 演示数据" : "狗王赛"}</span>
        <Link to="/leaderboard">排行榜</Link>
        <Link to="/analysis">出货分析</Link>
        <Link to="/history">历史记录</Link>
      </footer>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AccountProvider>
        <App />
      </AccountProvider>
    </BrowserRouter>
  </StrictMode>,
)
