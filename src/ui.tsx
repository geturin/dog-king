import { AlertCircle, ArrowLeft, LoaderCircle, PawPrint, RotateCw, X } from "lucide-react"
import { useEffect, useRef, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { pictureUrl } from "./api"
import type { Item } from "./model"

export function Avatar({ uid }: { uid: number }) {
  const n = (uid - 1) % 8
  return (
    <span
      aria-hidden="true"
      className="avatar"
      style={{ backgroundPosition: `${((n % 4) * 100) / 3}% ${n < 4 ? 0 : 100}%` }}
    />
  )
}

export function Medal({ rank }: { rank: number }) {
  if (rank > 3) return <span className="rank">{rank}</span>
  const [rim, fill, shine, ink, ribbon] = [
    ["#dd8205", "#ffbd21", "#ffed96", "#904707", "#fc6958"],
    ["#93a8c6", "#c3d3ea", "#f0f8ff", "#495e82", "#5d97ef"],
    ["#c27039", "#f09b61", "#ffdbac", "#793f24", "#e9784b"],
  ][rank - 1]
  return (
    <span className="rank medal">
      <svg viewBox="0 0 36 40" aria-hidden="true">
        <path d="M9 21 5 38l6-3 4 4 4-15 3 15 4-4 6 3-5-17Z" fill={ribbon} />
        <circle cx="18" cy="17" r="15" fill={rim} />
        <circle cx="18" cy="16" r="14.5" fill={fill} stroke={rim} />
        <path d="M4 16a14 14 0 0 1 28 0c-5-6-23-5-28 0" fill={shine} />
        <circle cx="18" cy="16" r="11.5" fill={fill} stroke={rim} />
        <path
          d="M8 17a10 10 0 0 1 15-10"
          fill="none"
          stroke={shine}
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <b style={{ color: ink }}>{rank}</b>
    </span>
  )
}

export function Picture({ item }: { item: Item }) {
  return (
    <img
      loading="lazy"
      src={pictureUrl(item.img)}
      alt={item.name}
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
      <PawPrint className="empty-icon" />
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
