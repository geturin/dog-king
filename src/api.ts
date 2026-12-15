import { useCallback, useEffect, useState } from "react"

const base = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "")

// Only used when a cookie has failed an actual login round trip. Scope this
// credential to one API, one tab and the handful of endpoints that use it.
const tabKey = "dogking.tabSession:" + base
const privatePaths = new Set([
  "/session",
  "/login",
  "/register",
  "/logout",
  "/getuUserScoreGroupByDate",
  "/updateUserScore/",
])

export function tabToken() {
  try {
    return sessionStorage.getItem(tabKey)
  } catch {
    return null
  }
}

export function saveTabToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(tabKey, token)
    else sessionStorage.removeItem(tabKey)
    return tabToken() === token
  } catch {
    return false
  }
}

function embedded() {
  try {
    return window.top?.location.origin !== window.location.origin
  } catch {
    return true
  }
}

export function pictureUrl(path: string) {
  return (
    base +
    (/^\/dogking\/images\/(?:[a-f0-9]{64}\.(?:jpg|png|webp)|unknown\.svg)$/.test(path)
      ? path
      : "/dogking/images/unknown.svg")
  )
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export function messageOf(error: unknown) {
  return error instanceof ApiError ? error.message : "连接失败，请检查网络后重试"
}

type Options = { method?: "GET" | "POST"; body?: unknown; signal?: AbortSignal }
export async function api<T>(path: string, { method = "GET", body, signal }: Options = {}): Promise<T> {
  const headers = new Headers({ Accept: "application/json" })
  const privateRequest = privatePaths.has(path.split("?")[0])
  if (privateRequest) {
    const token = tabToken()
    if (token) headers.set("X-DogKing-Session", token)
    if (embedded()) headers.set("X-DogKing-Embedded", "1")
  }
  if (body !== undefined && !(body instanceof FormData)) headers.set("Content-Type", "application/json")
  const response = await fetch(base + "/dogking" + path, {
    method,
    headers,
    credentials: "include",
    cache: "no-store",
    redirect: privateRequest ? "error" : "follow",
    body: body instanceof FormData ? body : JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) {
    const fallback = response.status === 422 ? "请检查输入内容" : "暂时无法加载数据，请稍后重试"
    throw new ApiError(typeof data?.detail === "string" ? data.detail : fallback, response.status)
  }
  return data as T
}

export function post<T>(path: string, body?: unknown) {
  return api<T>(path, { method: "POST", body })
}

// Include the request key in the state so navigating between snapshots can
// never show a previous event's results, even before the next effect runs.
export function useResource<T>(path: string) {
  const [version, bump] = useState(0)
  const retry = useCallback(() => bump((n) => n + 1), [])
  const key = JSON.stringify([path, version])
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setState({ key, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ key, error: messageOf(error) })
      })
    return () => controller.abort()
  }, [key, path])
  return {
    data: state?.key === key ? state.data : undefined,
    error: state?.key === key ? state.error : undefined,
    retry,
  }
}
