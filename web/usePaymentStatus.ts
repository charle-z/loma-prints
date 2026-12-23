import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import { transact, ApiError } from './client'
import { status } from './store'

export function usePaymentStatus(key: string | undefined, known: boolean, onClosed: () => void) {
  const dispatch = useDispatch()
  const [checking, setChecking] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!key) return
    const attemptKey = key
    let stopped = false
    let missing = false
    let checks = 0
    async function poll() {
      setChecking(true)
      let failed = false
      try {
        const info = await transact(attemptKey, missing ? { closeIfMissing: true } : {})
        if (stopped) return
        dispatch(status(info))
        if (info.status !== 'PENDING') return
      } catch (error) {
        if (stopped) return
        if (!known && error instanceof ApiError && error.code === 'CLOSED') {
          setChecking(false)
          onClosed()
          return
        }
        missing = !known && error instanceof ApiError && error.code === 'MISSING'
        failed = !missing
      }
      if (++checks < 5) timer = setTimeout(poll, checks * 2000)
      else {
        setUnavailable(failed)
        setChecking(false)
      }
    }
    let timer = setTimeout(poll, known ? 2200 : 0)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [key, known, onClosed, dispatch, attempt])
  function retry() {
    setUnavailable(false)
    setChecking(true)
    setAttempt((n) => n + 1)
  }
  return { checking, unavailable, retry }
}
