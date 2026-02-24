import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { search } from '../../api/client'

interface SearchResult {
  epics: { id: number; name: string; state: string }[]
  stories: { id: number; name: string; epicId: number | null }[]
  developers: { name: string }[]
}

interface Props {
  open: boolean
  onClose: () => void
}

export default function SearchDialog({ open, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  // Focus input on open
  useEffect(() => {
    if (open) {
      setQuery('')
      setResults(null)
      setSelectedIndex(0)
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [open])

  // Debounced search
  useEffect(() => {
    if (!query || query.length < 2) {
      setResults(null)
      return
    }

    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const data = await search(query)
        setResults(data)
        setSelectedIndex(0)
      } catch {
        setResults(null)
      } finally {
        setLoading(false)
      }
    }, 300)

    return () => clearTimeout(timer)
  }, [query])

  const allItems = useCallback(() => {
    if (!results) return []
    const items: { type: string; label: string; path: string }[] = []
    for (const e of results.epics) {
      items.push({ type: 'Epic', label: e.name, path: `/epic/${e.id}` })
    }
    for (const s of results.stories) {
      items.push({ type: 'Story', label: s.name, path: s.epicId ? `/epic/${s.epicId}` : '/' })
    }
    for (const d of results.developers) {
      items.push({ type: 'Developer', label: d.name, path: `/developer/${encodeURIComponent(d.name)}` })
    }
    return items
  }, [results])

  function handleKeyDown(e: React.KeyboardEvent) {
    const items = allItems()
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex(i => Math.min(i + 1, items.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex(i => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && items.length > 0) {
      e.preventDefault()
      navigate(items[selectedIndex].path)
      onClose()
    }
  }

  function handleSelect(path: string) {
    navigate(path)
    onClose()
  }

  if (!open) return null

  const items = allItems()

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />

      {/* Dialog */}
      <div className="relative w-full max-w-lg bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden">
        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-200">
          <svg className="w-5 h-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search epics, stories, developers..."
            className="flex-1 text-sm outline-none bg-transparent placeholder:text-gray-400"
          />
          <kbd className="hidden sm:inline-block text-xs text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">Esc</kbd>
        </div>

        {/* Results */}
        <div className="max-h-80 overflow-y-auto">
          {loading && (
            <div className="px-4 py-6 text-center text-sm text-gray-400">Searching...</div>
          )}

          {!loading && query.length >= 2 && items.length === 0 && (
            <div className="px-4 py-6 text-center text-sm text-gray-400">No results found</div>
          )}

          {!loading && items.length > 0 && (
            <ul className="py-1">
              {items.map((item, i) => (
                <li key={`${item.type}-${item.label}-${i}`}>
                  <button
                    onClick={() => handleSelect(item.path)}
                    className={`w-full text-left px-4 py-2.5 flex items-center gap-3 text-sm ${
                      i === selectedIndex ? 'bg-indigo-50 text-indigo-900' : 'text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <span className={`text-[10px] uppercase font-semibold tracking-wider px-1.5 py-0.5 rounded ${
                      item.type === 'Epic' ? 'bg-purple-100 text-purple-700' :
                      item.type === 'Story' ? 'bg-blue-100 text-blue-700' :
                      'bg-green-100 text-green-700'
                    }`}>
                      {item.type}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {!loading && query.length < 2 && (
            <div className="px-4 py-6 text-center text-xs text-gray-400">
              Type at least 2 characters to search
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
