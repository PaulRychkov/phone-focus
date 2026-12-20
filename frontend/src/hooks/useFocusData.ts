import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fallbackStatus,
  hasBridge,
  readChecks,
  readDelivery,
  readSnapshot,
  readStatus,
  type Check,
  type Delivery,
  type Snapshot,
  type Status,
} from '../bridge'

export const POLL_INTERVAL_MS = 20_000

export interface FocusData {
  status: Status
  snapshot: Snapshot | null
  checks: Check[]
  delivery: Delivery | null
  connected: boolean
  answered: boolean
  revision: number
}

async function readAll(): Promise<(last: FocusData | null) => FocusData> {
  const [status, snapshot, checks, delivery] = await Promise.all([readStatus(), readSnapshot(), readChecks(), readDelivery()])
  const answered = status !== undefined && snapshot !== undefined && checks !== undefined && delivery !== undefined
  return (last) => ({
    status: status ?? last?.status ?? fallbackStatus,
    snapshot: snapshot !== undefined ? snapshot : (last?.snapshot ?? null),
    checks: checks ?? last?.checks ?? [],
    delivery: delivery !== undefined ? delivery : (last?.delivery ?? null),
    connected: hasBridge(),
    answered,
    revision: (last?.revision ?? 0) + 1,
  })
}

export function useFocusData() {
  const [data, setData] = useState<FocusData | null>(null)
  const reading = useRef(false)
  const again = useRef(false)

  const refresh = useCallback(() => {
    if (reading.current) {
      again.current = true
      return
    }
    reading.current = true
    void (async () => {
      try {
        do {
          again.current = false
          setData(await readAll())
        } while (again.current)
      } finally {
        reading.current = false
      }
    })()
  }, [])

  useEffect(() => {
    const first = window.setTimeout(refresh, 0)
    const poll = window.setInterval(() => {
      if (!document.hidden) refresh()
    }, POLL_INTERVAL_MS)
    const onVisibility = () => {
      if (!document.hidden) refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.refresh = refresh
    return () => {
      window.clearTimeout(first)
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisibility)
      delete window.refresh
    }
  }, [refresh])

  return { data, refresh }
}
