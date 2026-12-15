import { AlertCircle, ArrowLeft, LoaderCircle, Inbox, RotateCw, X } from "lucide-react"
import { useEffect, useRef, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { pictureUrl } from "./api"
import type { Item } from "./model"

export function Avatar({ uid }: { uid: number }) {
  const n = (((uid - 1) % 8) + 8) % 8
  return (
    <span
      aria-hidden="true"
      className={n < 4 ? "avatar" : "avatar crew"}
      style={{ backgroundPosition: `${(n % 2) * 100}% ${n % 4 < 2 ? 0 : 100}%` }}
    />
  )
}

export function Rank({ rank }: { rank: number }) {
  return <span className={rank === 1 ? "rank first" : "rank"}>{String(rank).padStart(2, "0")}</span>
}

export function Picture({ item, decorative = false }: { item: Item; decorative?: boolean }) {
  return (
    <img
      loading="lazy"
      src={pictureUrl(item.img)}
      alt={decorative ? "" : item.name}
      title={item.name}
      onError={(e) => {
        const img = e.currentTarget
        if (!img.src.endsWith("unknown.svg")) img.src = pictureUrl("")
      }}
    />
  )
}

export function LoadState({ error, retry }: { error?: string; retry: () => void }) {
  return (
    <div className="load-state" role={error ? "alert" : "status"}>
      {error ? (
        <>
          <AlertCircle />
          {error}
          <button className="text-action" onClick={retry}>
            <RotateCw />
            重试
          </button>
        </>
      ) : (
        <>
          <LoaderCircle className="spin" />
          正在加载…
        </>
      )}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Inbox className="empty-icon" />
      <strong>{title}</strong>
      {children}
    </div>
  )
}

export function Back({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link className="text-action back-link" to={to}>
      <ArrowLeft />
      {children}
    </Link>
  )
}

export function Notice({ error, message }: { error?: string; message?: string }) {
  return error ? (
    <div role="alert" className="notice error">
      {error}
    </div>
  ) : message ? (
    <div role="status" className="notice success">
      {message}
    </div>
  ) : null
}

export function Confirm({
  title,
  children,
  onClose,
  onConfirm,
  confirmText = "确认",
  danger = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  onConfirm: () => void
  confirmText?: string
  danger?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby="confirm-title" onCancel={onClose} className="confirm">
      <div className="panel-top">
        <h2 id="confirm-title">{title}</h2>
        <button className="icon-button" aria-label="关闭" onClick={onClose}>
          <X />
        </button>
      </div>
      <p>{children}</p>
      <div className="actions">
        <button className="secondary" onClick={onClose}>
          取消
        </button>
        <button className={danger ? "primary danger" : "primary"} onClick={onConfirm}>
          {confirmText}
        </button>
      </div>
    </dialog>
  )
}
