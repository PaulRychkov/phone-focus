import { useCallback, useEffect, useRef, useState } from 'react'

export type PageId = 'permissions' | 'delivery' | 'log' | 'stats' | 'app'
export type TurnOffStep = 'question' | 'working'

export function useNavigation() {
  const [pages, setPages] = useState<PageId[]>([])
  const [turnOff, setTurnOff] = useState<TurnOffStep | null>(null)
  const latest = useRef({ pages, turnOff })

  const commit = useCallback((nextPages: PageId[], nextTurnOff: TurnOffStep | null) => {
    latest.current = { pages: nextPages, turnOff: nextTurnOff }
    setPages(nextPages)
    setTurnOff(nextTurnOff)
  }, [])

  const open = useCallback(
    (page: PageId) => commit([...latest.current.pages, page], latest.current.turnOff),
    [commit],
  )

  const askTurnOff = useCallback(
    (next: TurnOffStep | null) => commit(latest.current.pages, next),
    [commit],
  )

  const back = useCallback((): boolean => {
    const { pages: stack, turnOff: step } = latest.current
    if (step === 'working') return true
    if (step) {
      commit(stack, null)
      return true
    }
    if (stack.length > 0) {
      commit(stack.slice(0, -1), null)
      return true
    }
    return false
  }, [commit])

  useEffect(() => {
    window.handleBack = back
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') back()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      delete window.handleBack
    }
  }, [back])

  return { pages, turnOff, open, back, askTurnOff }
}
