import { StrictMode, useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom"
import { ChevronDown, LogOut, Menu, UserRound, X } from "lucide-react"
import "@fontsource-variable/nunito"
import "@fontsource-variable/noto-sans-sc"
import { post, messageOf } from "./api"
import { AccountProvider, AuthPage, useAccount } from "./auth"
import { Avatar, Empty, Notice } from "./ui"
import { BoardPage, HistoryPage, PlayerPage } from "./standings"
import { ReportPage } from "./picker"
import { Management } from "./management"
import "./styles.css"
import "./board.css"
import "./workspace.css"

const pages = [
  { path: "/", label: "首页" },
  { path: "/Update", label: "报分" },
  { path: "/leaderboard", label: "排行榜" },
  { path: "/history", label: "历史记录" },
]
// Management is direct-URL only. Never add these paths to participant navigation.
const adminRoutes = ["/date", "/item_score", "/items"]
function Header() {
  const { user, setUser, setAdmin } = useAccount()
  const navigate = useNavigate()
  const [menu, setMenu] = useState<"links" | "account" | null>(null)
  const [error, setError] = useState("")
  const location = useLocation()
  const path = location.pathname.toLowerCase()
  const activePath =
    path === "/view"
      ? new URLSearchParams(location.search).has("archive")
        ? "/history"
        : "/leaderboard"
      : path === "/register"
        ? "/update"
        : path
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    setMenu(null)
    setError("")
    window.scrollTo(0, 0)
    const title = document.querySelector("h1")?.textContent
    document.title = title ? title + " · 狗王赛" : "狗王赛"
  }, [location])
  useEffect(() => {
    if (!menu) return
    function close(e: Event) {
      if (!ref.current?.contains(e.target as Node)) setMenu(null)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setMenu(null)
    }
    document.addEventListener("pointerdown", close)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", close)
      document.removeEventListener("keydown", escape)
    }
  }, [menu])

  async function logout() {
    try {
      await post("/logout")
      setUser(null)
      setAdmin(null)
      navigate("/")
    } catch (e) {
      setError(messageOf(e))
    }
  }
  return (
    <header ref={ref} className="site-header">
      <div className="container nav-inner">
        <Link className="brand" to="/">
          <img alt="" src="/art/mark.svg" />
          狗王赛
        </Link>
        <nav className={menu === "links" ? "page-links opened" : "page-links"} aria-label="主导航">
          {pages.map((link) => {
            const current =
              activePath === link.path.toLowerCase() ||
              (link.path === "/history" && activePath.startsWith("/history/"))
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
              <button
                className="profile"
                aria-expanded={menu === "account"}
                onClick={() => setMenu(menu === "account" ? null : "account")}
              >
                <Avatar uid={user.uid} />
                <span>{user.name}</span>
                <ChevronDown />
              </button>
              {menu === "account" && (
                <div className="account-menu">
                  <Link to="/Update">
                    <UserRound />
                    我的报分
                  </Link>
                  <button onClick={logout}>
                    <LogOut />
                    退出登录
                  </button>
                  <Notice error={error} />
                </div>
              )}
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
            aria-expanded={menu === "links"}
            onClick={() => setMenu(menu === "links" ? null : "links")}
          >
            {menu === "links" ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  )
}

function App() {
  const { user, demo } = useAccount()
  const { pathname } = useLocation()
  const isAuth = !user && ["/update", "/register"].includes(pathname.toLowerCase())
  return (
    <div className={`app ${pathname === "/" ? "home" : isAuth ? "account-page" : "subpage"}`}>
      <div className="sky" aria-hidden="true" />
      <Header />
      <Routes>
        <Route path="/" element={<BoardPage home />} />
        <Route path="/leaderboard" element={<BoardPage />} />
        <Route path="/leaderborad" element={<Navigate to="/leaderboard" replace />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/history/:archive" element={<BoardPage />} />
        <Route path="/view" element={<PlayerPage />} />
        <Route path="/Update" element={user ? <ReportPage user={user} /> : <AuthPage key="login" />} />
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
