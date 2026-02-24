import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTeams, useAllTeams } from '../../hooks/useTeams'
import { setTeamHidden } from '../../api/client'

const navItems = [
  { to: '/', label: 'Dashboard', icon: '\u25FB' },
  { to: '/upload', label: 'Upload CSV', icon: '\u2191' },
  { to: '/monthly', label: 'Monthly Analysis', icon: '\u25C8' },
  { to: '/settings', label: 'Settings', icon: '\u2699' },
]

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
    isActive
      ? 'bg-slate-800 text-white'
      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
  }`

export default function Sidebar() {
  const { data: teams, isLoading } = useTeams()
  const [managing, setManaging] = useState(false)
  const allTeamsQuery = useAllTeams()
  const queryClient = useQueryClient()

  const toggleHidden = useMutation({
    mutationFn: ({ groupId, hidden }: { groupId: string; hidden: boolean }) =>
      setTeamHidden(groupId, hidden),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teams'] })
      queryClient.invalidateQueries({ queryKey: ['allTeams'] })
    },
  })

  const allTeams = managing ? allTeamsQuery.data : null

  return (
    <aside className="w-60 bg-slate-900 text-slate-300 flex flex-col min-h-screen shrink-0">
      {/* Logo */}
      <div className="px-5 py-5 border-b border-slate-700">
        <h1 className="text-lg font-bold text-white tracking-tight">Time Tracker</h1>
        <p className="text-xs text-slate-500 mt-0.5">Developer Hours</p>
      </div>

      {/* Main Nav */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className={linkClass}>
            <span className="text-base">{item.icon}</span>
            {item.label}
          </NavLink>
        ))}

        {/* Teams Section */}
        <div className="pt-6">
          <div className="flex items-center justify-between px-3 mb-2">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Teams
            </h3>
            <button
              onClick={() => setManaging(!managing)}
              className={`text-[10px] font-medium transition-colors ${
                managing ? 'text-indigo-400 hover:text-indigo-300' : 'text-slate-600 hover:text-slate-400'
              }`}
            >
              {managing ? 'Done' : 'Manage'}
            </button>
          </div>
          <div className="space-y-0.5">
            {/* All Teams link */}
            {!managing && (
              <NavLink to="/all-teams" className={linkClass}>
                <span className="w-2 h-2 rounded-sm bg-indigo-500 shrink-0" />
                <span className="truncate">All Teams</span>
              </NavLink>
            )}

            {isLoading && !managing && (
              <>
                {[1, 2, 3].map(i => (
                  <div key={i} className="px-3 py-2">
                    <div className="h-4 bg-slate-800 rounded animate-pulse" />
                  </div>
                ))}
              </>
            )}

            {!isLoading && !managing && (!teams || teams.length === 0) && (
              <NavLink to="/settings" className="px-3 py-2 text-xs text-slate-600 italic block hover:text-slate-400">
                Sync to load teams &rarr;
              </NavLink>
            )}

            {/* Normal mode: show visible teams */}
            {!managing && teams?.map((team) => (
              <NavLink
                key={team.id}
                to={`/team/${team.id}`}
                className={linkClass}
              >
                <span className="w-2 h-2 rounded-full bg-slate-600 shrink-0" />
                <span className="truncate">{team.name}</span>
              </NavLink>
            ))}

            {/* Manage mode: show all teams with toggle switches */}
            {managing && allTeams?.map((team) => (
              <div
                key={team.id}
                className="flex items-center gap-2 px-3 py-2 rounded-md"
              >
                <button
                  onClick={() => toggleHidden.mutate({ groupId: team.id, hidden: !team.hidden })}
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors shrink-0 ${
                    team.hidden ? 'bg-slate-700' : 'bg-indigo-500'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                      team.hidden ? 'translate-x-0.5' : 'translate-x-3.5'
                    }`}
                  />
                </button>
                <span className={`text-sm truncate ${team.hidden ? 'text-slate-600 line-through' : 'text-slate-300'}`}>
                  {team.name}
                </span>
              </div>
            ))}

            {managing && allTeamsQuery.isLoading && (
              <div className="px-3 py-2">
                <div className="h-4 bg-slate-800 rounded animate-pulse" />
              </div>
            )}
          </div>
        </div>
      </nav>
    </aside>
  )
}
