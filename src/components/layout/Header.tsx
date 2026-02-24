import { Link } from 'react-router-dom'

interface HeaderProps {
  title?: string
  onSearchOpen?: () => void
}

export default function Header({ title, onSearchOpen }: HeaderProps) {
  return (
    <header className="h-14 bg-white border-b border-gray-200 flex items-center justify-between px-6 shrink-0">
      <div>
        {title && <h2 className="text-lg font-semibold text-gray-900">{title}</h2>}
      </div>
      <div className="flex items-center gap-3">
        <button
          onClick={onSearchOpen}
          className="flex items-center gap-2 px-3 py-1.5 text-sm text-gray-400 border border-gray-200 rounded-md hover:border-gray-300 hover:text-gray-500 transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          Search
          <kbd className="hidden sm:inline text-[10px] bg-gray-100 px-1.5 py-0.5 rounded">Ctrl+K</kbd>
        </button>
        <Link
          to="/upload"
          className="px-3 py-1.5 bg-slate-900 text-white text-sm font-medium rounded-md hover:bg-slate-800 transition-colors"
        >
          Upload CSV
        </Link>
      </div>
    </header>
  )
}
