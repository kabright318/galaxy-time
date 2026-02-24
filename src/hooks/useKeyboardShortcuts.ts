import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

interface Options {
  onSearchOpen: () => void
  onSearchClose: () => void
  isSearchOpen: boolean
}

export default function useKeyboardShortcuts({ onSearchOpen, onSearchClose, isSearchOpen }: Options) {
  const navigate = useNavigate()

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      const isInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement

      // Escape always closes search
      if (e.key === 'Escape' && isSearchOpen) {
        e.preventDefault()
        onSearchClose()
        return
      }

      // Ctrl/Cmd+K — toggle search
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        if (isSearchOpen) onSearchClose()
        else onSearchOpen()
        return
      }

      // Don't trigger navigation shortcuts when typing in inputs
      if (isInput) return

      if ((e.ctrlKey || e.metaKey) && e.key === 'u') {
        e.preventDefault()
        navigate('/upload')
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'd') {
        e.preventDefault()
        navigate('/')
      }
    }

    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [navigate, onSearchOpen, onSearchClose, isSearchOpen])
}
