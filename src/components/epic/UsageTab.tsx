import { useState, useEffect, useMemo, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Legend, ReferenceLine
} from 'recharts'
import { useUsageConfig, useUsageData, useMixpanelEvents, useMixpanelModules, useMixpanelScanStatus, useMixpanelScan } from '../../hooks/useUsageData'
import { updateUsageConfig } from '../../api/client'
import { useToast } from '../../contexts/ToastContext'
import { formatDateShort, formatNumber } from '../../utils/formatters'

interface UsageTabProps {
  epicId: number
}

/** Format relative time like "2 min ago", "3 hours ago" */
function formatTimeAgo(isoDate: string): string {
  const diff = Date.now() - new Date(isoDate).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

export default function UsageTab({ epicId }: UsageTabProps) {
  const configQuery = useUsageConfig(epicId)
  const modulesQuery = useMixpanelModules()
  const scanStatus = useMixpanelScanStatus()
  const scanMutation = useMixpanelScan()
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [goLiveDate, setGoLiveDate] = useState('')
  const [selectedModule, setSelectedModule] = useState('')
  const [selectedEvent, setSelectedEvent] = useState('')
  const [eventSearch, setEventSearch] = useState('')
  const [showDropdown, setShowDropdown] = useState(false)
  const [saving, setSaving] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  // Fetch events filtered by selected module
  const eventsQuery = useMixpanelEvents(selectedModule || undefined)

  // Auto-trigger scan if Mixpanel is configured but no metadata exists yet
  useEffect(() => {
    if (scanStatus.data?.configured && !scanStatus.data.hasData && !scanStatus.data.scanning) {
      scanMutation.mutate(undefined, {
        onSuccess: () => toast('success', 'Mixpanel events loaded'),
        onError: (err) => toast('error', `Scan failed: ${(err as Error).message}`),
      })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanStatus.data?.configured, scanStatus.data?.hasData])

  // Populate form from saved config
  useEffect(() => {
    if (configQuery.data) {
      setGoLiveDate(configQuery.data.go_live_date || '')
      setSelectedModule(configQuery.data.module || '')
      setSelectedEvent(configQuery.data.mixpanel_event || '')
    }
  }, [configQuery.data])

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Fetch usage data when both config values are set
  const dataQuery = useUsageData(epicId, goLiveDate || null, selectedEvent || null)

  // Filter events for searchable dropdown — no cap, show all matches
  const filteredEvents = useMemo(() => {
    if (!eventsQuery.data) return []
    if (!eventSearch) return eventsQuery.data
    return eventsQuery.data.filter(e =>
      e.toLowerCase().includes(eventSearch.toLowerCase())
    )
  }, [eventsQuery.data, eventSearch])

  async function handleSave() {
    setSaving(true)
    try {
      await updateUsageConfig(epicId, {
        goLiveDate: goLiveDate || null,
        mixpanelEvent: selectedEvent || null,
        module: selectedModule || null,
      })
      queryClient.invalidateQueries({ queryKey: ['usageConfig', epicId] })
      queryClient.invalidateQueries({ queryKey: ['usageData', epicId] })
      toast('success', 'Usage config saved')
    } catch (err: any) {
      toast('error', err.message)
    } finally {
      setSaving(false)
    }
  }

  // When module changes, clear the selected event if it's not in the new list
  function handleModuleChange(mod: string) {
    setSelectedModule(mod)
    setSelectedEvent('')
    setEventSearch('')
  }

  function handleRefreshScan() {
    scanMutation.mutate(undefined, {
      onSuccess: (data) => {
        toast('success', `Refreshed: ${data.events ?? 0} events, ${data.modules ?? 0} modules`)
      },
      onError: (err) => toast('error', `Scan failed: ${(err as Error).message}`),
    })
  }

  const isScanning = scanMutation.isPending || scanStatus.data?.scanning

  // Check if Mixpanel is configured
  if (scanStatus.data && !scanStatus.data.configured) {
    return (
      <div className="mt-6 text-center py-12">
        <p className="text-sm text-gray-500">Mixpanel is not configured.</p>
        <p className="text-sm text-gray-400 mt-1">
          Add your Mixpanel credentials in{' '}
          <a href="/settings" className="text-indigo-500 hover:text-indigo-700">Settings</a>{' '}
          to use this feature.
        </p>
      </div>
    )
  }

  return (
    <div className="mt-6 space-y-6">
      {/* Config Panel */}
      <div className="bg-white rounded-lg border border-gray-200 p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">
            Usage Configuration
          </h3>
          <div className="flex items-center gap-2">
            {scanStatus.data?.lastScanned && (
              <span className="text-xs text-gray-400" title={`Last scanned: ${scanStatus.data.lastScanned}`}>
                Updated {formatTimeAgo(scanStatus.data.lastScanned)}
              </span>
            )}
            <button
              onClick={handleRefreshScan}
              disabled={!!isScanning}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 rounded-md hover:bg-gray-200 disabled:opacity-50 transition-colors"
              title="Refresh event & module list from Mixpanel"
            >
              <svg className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              {isScanning ? 'Scanning...' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* Show initial loading banner while first scan runs */}
        {isScanning && !scanStatus.data?.hasData && (
          <div className="mb-4 flex items-center gap-2 px-3 py-2 bg-indigo-50 border border-indigo-100 rounded-md">
            <svg className="w-4 h-4 text-indigo-500 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            <span className="text-sm text-indigo-700">Loading events from Mixpanel for the first time...</span>
          </div>
        )}

        <div className="flex items-end gap-4 flex-wrap">
          {/* Go-live date picker */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Go-live Date</label>
            <input
              type="date"
              value={goLiveDate}
              onChange={e => setGoLiveDate(e.target.value)}
              className="px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
            />
          </div>

          {/* Module dropdown */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Module</label>
            <select
              value={selectedModule}
              onChange={e => handleModuleChange(e.target.value)}
              className="px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white"
            >
              <option value="">All modules</option>
              {modulesQuery.data?.map(mod => (
                <option key={mod} value={mod}>{mod}</option>
              ))}
            </select>
          </div>

          {/* Searchable event dropdown */}
          <div className="relative" ref={dropdownRef}>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Mixpanel Event
              {eventsQuery.data && (
                <span className="text-xs text-gray-400 font-normal ml-1">
                  ({eventsQuery.data.length} available)
                </span>
              )}
            </label>
            <input
              type="text"
              value={showDropdown ? eventSearch : selectedEvent}
              onChange={e => { setEventSearch(e.target.value); setShowDropdown(true) }}
              onFocus={() => { setShowDropdown(true); setEventSearch('') }}
              placeholder={isScanning ? 'Scanning...' : eventsQuery.data?.length === 0 ? 'No events — click Refresh' : 'Search events...'}
              className="w-72 px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
            />
            {showDropdown && filteredEvents.length > 0 && (
              <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-md shadow-lg max-h-60 overflow-y-auto">
                {filteredEvents.map(event => (
                  <button
                    key={event}
                    onClick={() => {
                      setSelectedEvent(event)
                      setEventSearch('')
                      setShowDropdown(false)
                    }}
                    className={`w-full text-left px-3 py-2 text-sm hover:bg-indigo-50 transition-colors ${
                      event === selectedEvent ? 'bg-indigo-50 text-indigo-700 font-medium' : 'text-gray-700'
                    }`}
                  >
                    {event}
                  </button>
                ))}
              </div>
            )}
            {showDropdown && filteredEvents.length === 0 && eventSearch && (
              <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-md shadow-lg p-3">
                <p className="text-sm text-gray-400">No events match "{eventSearch}"</p>
              </div>
            )}
          </div>

          <button
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>

      {/* Loading state */}
      {dataQuery.isLoading && (
        <div className="animate-pulse space-y-6">
          <div className="bg-white rounded-lg border border-gray-200 p-4 h-80" />
          <div className="bg-white rounded-lg border border-gray-200 p-4 h-64" />
        </div>
      )}

      {dataQuery.error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4">
          <p className="text-sm text-red-600">Failed to load usage data: {(dataQuery.error as Error).message}</p>
        </div>
      )}

      {dataQuery.data && (
        <>
          {/* Line Chart */}
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Weekly Event Count</h3>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={dataQuery.data.chart} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="week"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: string) => formatDateShort(v)}
                />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  labelFormatter={(v: any) => `Week of ${formatDateShort(String(v))}`}
                  formatter={(value: any, name: any) => [
                    formatNumber(Math.round(Number(value) * 10) / 10),
                    name === 'count' ? 'Events' : '4-wk Avg'
                  ]}
                  contentStyle={{ fontSize: 12 }}
                />
                <Legend />
                <ReferenceLine
                  x={dataQuery.data.goLiveWeek}
                  stroke="#ef4444"
                  strokeDasharray="3 3"
                  label={{ value: 'Go-live', position: 'top', fontSize: 11, fill: '#ef4444' }}
                />
                <Line
                  type="monotone"
                  dataKey="count"
                  stroke="#6366f1"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  name="Events"
                />
                <Line
                  type="monotone"
                  dataKey="movingAvg"
                  stroke="#22c55e"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                  name="4-wk Avg"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Company Breakdown Table */}
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              Company Breakdown ({dataQuery.data.companies.length} companies)
            </h3>
            {dataQuery.data.companies.length === 0 ? (
              <p className="text-sm text-gray-400 py-4 text-center">
                No company data found. Ensure events have a "company" property.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th className="py-2 px-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider sticky left-0 bg-white z-10">
                        Company
                      </th>
                      {dataQuery.data.weeks.map((week, i) => (
                        <th
                          key={week}
                          className={`py-2 px-2 text-right text-xs font-medium uppercase tracking-wider whitespace-nowrap ${
                            i < dataQuery.data!.goLiveWeekIdx ? 'text-gray-400' : 'text-gray-600'
                          }`}
                        >
                          {formatDateShort(week)}
                        </th>
                      ))}
                      <th className="py-2 px-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider border-l border-gray-200 whitespace-nowrap">
                        Before
                      </th>
                      <th className="py-2 px-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider whitespace-nowrap">
                        After
                      </th>
                      <th className="py-2 px-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider whitespace-nowrap">
                        Delta
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {dataQuery.data.companies.map(row => (
                      <tr key={row.company} className="hover:bg-gray-50 transition-colors">
                        <td className="py-2 px-3 text-gray-900 font-medium truncate max-w-[200px] sticky left-0 bg-white z-10">
                          {row.company}
                        </td>
                        {row.weeks.map((count, i) => (
                          <td
                            key={i}
                            className={`py-2 px-2 text-right tabular-nums ${
                              i < dataQuery.data!.goLiveWeekIdx ? 'text-gray-400' : 'text-gray-700'
                            }`}
                          >
                            {count > 0 ? formatNumber(count) : '-'}
                          </td>
                        ))}
                        <td className="py-2 px-2 text-right tabular-nums text-gray-600 border-l border-gray-200">
                          {formatNumber(row.totalBefore)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-gray-600">
                          {formatNumber(row.totalAfter)}
                        </td>
                        <td className={`py-2 px-2 text-right tabular-nums font-semibold ${
                          row.delta > 0 ? 'text-emerald-600' : row.delta < 0 ? 'text-red-600' : 'text-gray-400'
                        }`}>
                          {row.delta > 0 ? '+' : ''}{formatNumber(row.delta)}
                        </td>
                      </tr>
                    ))}
                    {/* Total row */}
                    <tr className="border-t-2 border-gray-300 bg-gray-50 font-semibold">
                      <td className="py-2 px-3 text-gray-900 sticky left-0 bg-gray-50 z-10">Total</td>
                      {dataQuery.data.totalRow.weeks.map((count, i) => (
                        <td key={i} className="py-2 px-2 text-right tabular-nums text-gray-700">
                          {formatNumber(count)}
                        </td>
                      ))}
                      <td className="py-2 px-2 text-right tabular-nums text-gray-700 border-l border-gray-200">
                        {formatNumber(dataQuery.data.totalRow.totalBefore)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-gray-700">
                        {formatNumber(dataQuery.data.totalRow.totalAfter)}
                      </td>
                      <td className={`py-2 px-2 text-right tabular-nums ${
                        dataQuery.data.totalRow.delta > 0 ? 'text-emerald-600' : dataQuery.data.totalRow.delta < 0 ? 'text-red-600' : 'text-gray-400'
                      }`}>
                        {dataQuery.data.totalRow.delta > 0 ? '+' : ''}{formatNumber(dataQuery.data.totalRow.delta)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {!goLiveDate && !selectedEvent && !dataQuery.data && !dataQuery.isLoading && (
        <div className="text-center py-12 text-gray-400 text-sm">
          Set a go-live date and select a Mixpanel event to view usage data.
        </div>
      )}
    </div>
  )
}
