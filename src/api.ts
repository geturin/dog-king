import { useCallback, useEffect, useState } from "react"

const base = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "")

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

type Options = { method?: "GET" | "POST"; body?: unknown; admin?: string; signal?: AbortSignal }
export async function api<T>(
  path: string,
  { method = "GET", body, admin, signal }: Options = {},
): Promise<T> {
  const headers = new Headers({ Accept: "application/json" })
  if (admin) headers.set("X-Dogking-Admin", encodeURIComponent(admin))
  if (body !== undefined && !(body instanceof FormData)) headers.set("Content-Type", "application/json")
  const response = await fetch(base + "/dogking" + path, {
    method,
    headers,
    credentials: "include",
    cache: "no-store",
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

export function post<T>(path: string, body?: unknown, admin?: string) {
  return api<T>(path, { method: "POST", body, admin })
}

// Include the request key in the state so navigating between snapshots can
// never show a previous event's results, even before the next effect runs.
export function useResource<T>(path: string, admin?: string) {
  const [version, bump] = useState(0)
  const retry = useCallback(() => bump((n) => n + 1), [])
  const key = JSON.stringify([path, admin, version])
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    api<T>(path, { signal: controller.signal, admin })
      .then((data) => {
        if (!controller.signal.aborted) setState({ key, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ key, error: messageOf(error) })
      })
    return () => controller.abort()
  }, [key, path, admin])
  return {
    data: state?.key === key ? state.data : undefined,
    error: state?.key === key ? state.error : undefined,
    retry,
  }
}
