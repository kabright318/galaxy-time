import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import Header from './Header'
import SearchDialog from '../common/SearchDialog'
import useKeyboardShortcuts from '../../hooks/useKeyboardShortcuts'

export default function AppShell() {
  const [searchOpen, setSearchOpen] = useState(false)

  useKeyboardShortcuts({
    onSearchOpen: () => setSearchOpen(true),
    onSearchClose: () => setSearchOpen(false),
    isSearchOpen: searchOpen,
  })

  return (
    <div className="flex h-screen bg-gray-50">
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header onSearchOpen={() => setSearchOpen(true)} />
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  )
}
