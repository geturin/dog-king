import { splitIds } from "./model"

type Draft = {
  uid: number
  date: string
  previous: string | null
  value: string
}

// Only keep changes in the current tab. A new login, a new score date or a
// changed report on the server must never restore an earlier selection.
const key = "dogking.reportDraft:" + (import.meta.env.VITE_API_BASE || "")

export function clearDraft() {
  try {
    sessionStorage.removeItem(key)
  } catch {
    /* Tab storage is optional. */
  }
}

export function saveDraft(draft: Draft) {
  if (draft.value === (draft.previous ?? "")) return clearDraft()
  try {
    sessionStorage.setItem(key, JSON.stringify(draft))
  } catch {
    /* Reporting also works in embedded views without web storage. */
  }
}

export function restoreDraft(uid: number, date: string, previous: string | undefined) {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    const stored = JSON.parse(raw) as Partial<Draft>
    if (
      stored.uid === uid &&
      stored.date === date &&
      stored.previous === (previous ?? null) &&
      typeof stored.value === "string" &&
      stored.value.length <= 100000
    )
      return splitIds(stored.value)
  } catch {
    /* Ignore unavailable storage or a malformed draft. */
  }
  clearDraft()
  return null
}
