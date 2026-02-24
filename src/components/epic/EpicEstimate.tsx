import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { updateEpicEstimate } from '../../api/client'
import { formatHours } from '../../utils/formatters'

interface EpicEstimateProps {
  epicId: number
  currentEstimate: number | null
}

export default function EpicEstimate({ epicId, currentEstimate }: EpicEstimateProps) {
  const [editing, setEditing] = useState(false)
  const [hours, setHours] = useState(currentEstimate?.toString() || '')
  const [saving, setSaving] = useState(false)
  const queryClient = useQueryClient()

  async function handleSave() {
    const value = parseFloat(hours)
    if (isNaN(value) || value < 0) return

    setSaving(true)
    try {
      await updateEpicEstimate(epicId, { estimatedHours: value })
      await queryClient.invalidateQueries({ queryKey: ['epic', epicId] })
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <div className="inline-flex items-center gap-2">
        <input
          type="number"
          min="0"
          step="0.5"
          value={hours}
          onChange={e => setHours(e.target.value)}
          className="w-24 px-2 py-1 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
          placeholder="Hours"
          autoFocus
          onKeyDown={e => {
            if (e.key === 'Enter') handleSave()
            if (e.key === 'Escape') setEditing(false)
          }}
        />
        <span className="text-xs text-gray-400">hrs</span>
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-2 py-1 text-xs font-medium text-white bg-indigo-600 rounded hover:bg-indigo-700 disabled:opacity-50"
        >
          {saving ? '...' : 'Save'}
        </button>
        <button
          onClick={() => setEditing(false)}
          className="px-2 py-1 text-xs text-gray-500 hover:text-gray-700"
        >
          Cancel
        </button>
      </div>
    )
  }

  if (currentEstimate != null) {
    return (
      <button
        onClick={() => { setHours(currentEstimate.toString()); setEditing(true) }}
        className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-indigo-600 transition-colors group"
      >
        <span>Est: {formatHours(currentEstimate)}</span>
        <svg className="w-3.5 h-3.5 text-gray-400 group-hover:text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
        </svg>
      </button>
    )
  }

  return (
    <button
      onClick={() => setEditing(true)}
      className="text-sm text-indigo-500 hover:text-indigo-700 transition-colors"
    >
      Set estimate
    </button>
  )
}
