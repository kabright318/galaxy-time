import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getStoryTimeline } from '../../api/client'
import { formatHours, formatDate } from '../../utils/formatters'
import type { StoryReport } from '../../types/reports'
import type { TimelineItem } from '../../types/reports'

interface StoryTimelineSidebarProps {
  story: StoryReport | null
  onClose: () => void
}

export default function StoryTimelineSidebar({ story, onClose }: StoryTimelineSidebarProps) {
  const isOpen = story !== null

  const { data, isLoading, error } = useQuery({
    queryKey: ['storyTimeline', story?.storyId],
    queryFn: () => getStoryTimeline(story!.storyId),
    enabled: isOpen,
  })

  return (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 bg-black/20 z-40 transition-opacity duration-300 ${
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
      />

      {/* Sidebar panel */}
      <div
        className={`fixed top-0 right-0 h-full w-[420px] bg-white shadow-2xl z-50 flex flex-col transform transition-transform duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-gray-200 shrink-0">
          <div className="flex items-start justify-between">
            <div className="min-w-0 flex-1 pr-4">
              <h2 className="text-base font-semibold text-gray-900 line-clamp-2">
                {story?.name}
              </h2>
              <div className="flex gap-4 mt-1.5">
                <span className="text-sm text-gray-500">#{story?.storyId}</span>
                {story && story.totalHours > 0 && (
                  <span className="text-sm text-gray-500">{formatHours(story.totalHours)}</span>
                )}
                {story?.points != null && (
                  <span className="text-sm text-gray-500">{story.points} pts</span>
                )}
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1 -mr-1 text-gray-400 hover:text-gray-600 transition-colors rounded-md hover:bg-gray-100"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Content area */}
        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <TimelineSkeleton />
          ) : error ? (
            <div className="px-6 py-8 text-center text-sm text-red-500">
              Failed to load timeline
            </div>
          ) : data ? (
            <TimelineContent timeline={data.timeline} shortcutError={data.shortcutError} />
          ) : null}
        </div>
      </div>
    </>
  )
}

function TimelineContent({ timeline, shortcutError }: { timeline: TimelineItem[]; shortcutError: string | null }) {
  // Group by date
  const grouped = new Map<string, TimelineItem[]>()
  for (const item of timeline) {
    const existing = grouped.get(item.date) || []
    existing.push(item)
    grouped.set(item.date, existing)
  }

  const dates = [...grouped.keys()].sort((a, b) => b.localeCompare(a))

  if (dates.length === 0) {
    return (
      <div className="px-6 py-8 text-center text-sm text-gray-400">
        No activity recorded for this story.
      </div>
    )
  }

  return (
    <div>
      {shortcutError && (
        <div className="px-6 py-2 bg-amber-50 border-b border-amber-100 text-xs text-amber-700">
          Shortcut data unavailable: {shortcutError}
        </div>
      )}
      {dates.map(date => (
        <div key={date}>
          <div className="sticky top-0 bg-gray-50 px-6 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-100">
            {formatDate(date)}
          </div>
          <div className="divide-y divide-gray-50">
            {grouped.get(date)!.map((item, i) => (
              <TimelineItemRow key={`${date}-${i}`} item={item} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function ExpandableText({ text, clampClass, className }: { text: string; clampClass: string; className?: string }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <p
      className={`${className || ''} ${expanded ? '' : clampClass} cursor-pointer`}
      onClick={() => setExpanded(!expanded)}
    >
      {text}
    </p>
  )
}

function getStatusChangeColors(fromState: string, toState: string) {
  const from = fromState.toLowerCase()
  const to = toState.toLowerCase()

  // To Do → In Progress: blue
  if (from.includes('to do') && to.includes('in progress'))
    return { bg: 'bg-blue-50/60', border: 'border-blue-400', icon: 'text-blue-500', arrow: 'text-blue-500', badge: 'bg-blue-200 text-blue-800' }

  // In Progress → QA Review: yellow
  if (from.includes('in progress') && to.includes('qa'))
    return { bg: 'bg-amber-50/60', border: 'border-amber-400', icon: 'text-amber-500', arrow: 'text-amber-500', badge: 'bg-amber-200 text-amber-800' }

  // QA Review → In Progress: red (sent back)
  if (from.includes('qa') && to.includes('in progress'))
    return { bg: 'bg-red-50/60', border: 'border-red-400', icon: 'text-red-500', arrow: 'text-red-500', badge: 'bg-red-200 text-red-800' }

  // QA Review → Ready for Production: green
  if (from.includes('qa') && to.includes('ready'))
    return { bg: 'bg-emerald-50/60', border: 'border-emerald-400', icon: 'text-emerald-500', arrow: 'text-emerald-500', badge: 'bg-emerald-200 text-emerald-800' }

  // Ready for Production → On Production: gray
  if (from.includes('ready') && to.includes('production'))
    return { bg: 'bg-gray-50/60', border: 'border-gray-400', icon: 'text-gray-500', arrow: 'text-gray-500', badge: 'bg-gray-200 text-gray-700' }

  // Default fallback: neutral purple
  return { bg: 'bg-violet-50/60', border: 'border-violet-400', icon: 'text-violet-500', arrow: 'text-violet-500', badge: 'bg-violet-200 text-violet-800' }
}

function TimelineItemRow({ item }: { item: TimelineItem }) {
  if (item.type === 'time_entry') {
    return (
      <div className="px-6 py-3 hover:bg-gray-50 transition-colors">
        <div className="flex items-start gap-3">
          <span className="w-2 h-2 rounded-full bg-indigo-400 shrink-0 mt-1.5" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-gray-900">{item.developerName}</span>
              <span className="text-sm font-medium text-indigo-600 tabular-nums">{formatHours(item.hours)}</span>
            </div>
            {item.description && (
              <ExpandableText text={item.description} clampClass="line-clamp-3" className="text-xs text-gray-500 mt-0.5" />
            )}
          </div>
        </div>
      </div>
    )
  }

  if (item.type === 'comment') {
    return (
      <div className="px-6 py-3 hover:bg-gray-50 transition-colors">
        <div className="flex items-start gap-3">
          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 mt-1.5" />
          <div className="flex-1 min-w-0">
            <div>
              <span className="text-xs font-medium text-gray-700">{item.author}</span>
              <span className="text-[11px] text-gray-400 ml-2">commented</span>
            </div>
            <ExpandableText text={item.text} clampClass="line-clamp-4" className="text-xs text-gray-600 mt-1 whitespace-pre-wrap" />
          </div>
        </div>
      </div>
    )
  }

  if (item.type === 'status_change') {
    const colors = getStatusChangeColors(item.fromState, item.toState)
    return (
      <div className={`px-6 py-3 ${colors.bg} border-l-4 ${colors.border}`}>
        <div className="flex items-start gap-3">
          <svg className={`w-4 h-4 ${colors.icon} shrink-0 mt-0.5`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
          </svg>
          <div className="flex-1 min-w-0">
            <div className="text-xs font-medium text-gray-700">{item.author}</div>
            <div className="flex items-center gap-2 mt-1">
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-gray-200 text-gray-700">
                {item.fromState}
              </span>
              <svg className={`w-4 h-4 ${colors.arrow} shrink-0`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
              </svg>
              <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${colors.badge}`}>
                {item.toState}
              </span>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // activity
  return (
    <div className="px-6 py-2.5 hover:bg-gray-50 transition-colors">
      <div className="flex items-start gap-3">
        <span className="w-2 h-2 rounded-full bg-gray-300 shrink-0 mt-1.5" />
        <div className="flex-1 min-w-0">
          <span className="text-xs text-gray-500">
            <span className="font-medium text-gray-700">{item.author}</span>
            {' '}{item.action}
          </span>
        </div>
      </div>
    </div>
  )
}

function TimelineSkeleton() {
  return (
    <div className="animate-pulse">
      {[...Array(3)].map((_, i) => (
        <div key={i}>
          <div className="px-6 py-2 bg-gray-50">
            <div className="h-3 w-20 bg-gray-200 rounded" />
          </div>
          {[...Array(2)].map((_, j) => (
            <div key={j} className="px-6 py-3">
              <div className="flex gap-3">
                <div className="w-2 h-2 rounded-full bg-gray-200 mt-1.5" />
                <div className="flex-1">
                  <div className="h-3 w-32 bg-gray-200 rounded" />
                  <div className="h-2 w-48 bg-gray-100 rounded mt-1.5" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
