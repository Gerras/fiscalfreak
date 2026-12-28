import { useCallback, useEffect, useState } from 'react'
import { restoreFilter, saveFilters, type Preference } from './urlFilters'

export function useUrlFilters(active: boolean, key: Preference, choices: string[], fallback = '') {
  const [params, setParams] = useState<URLSearchParams>()
  useEffect(() => {
    if (!active) {
      setParams(undefined)
      return
    }
    function restore() {
      if (window.location.hash !== (key === 'month' ? '#spending' : '#budget')) return
      restoreFilter(key, choices, fallback)
      setParams(new URL(window.location.href).searchParams)
    }
    restore()
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [active, key, choices, fallback])

  const change = useCallback((...args: Parameters<typeof saveFilters>) => {
    saveFilters(...args)
    setParams(new URL(window.location.href).searchParams)
  }, [])
  return { params, change }
}
