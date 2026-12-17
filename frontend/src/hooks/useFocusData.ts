import { useCallback, useEffect, useState } from 'react'
import {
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
  revision: number
}

function readAll(revision: number): FocusData {
  return {
    status: readStatus(),
    snapshot: readSnapshot(),
    checks: readChecks(),
    delivery: readDelivery(),
    connected: hasBridge(),
    revision,
  }
}

export function useFocusData() {
  const [data, setData] = useState<FocusData | null>(null)

  const refresh = useCallback(() => setData((previous) => readAll((previous?.revision ?? 0) + 1)), [])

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
