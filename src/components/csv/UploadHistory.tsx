import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getUploadHistory, deleteUpload } from '../../api/client'
import { formatDate } from '../../utils/formatters'
import type { CsvUpload } from '../../types/csv'

export default function UploadHistory() {
  const queryClient = useQueryClient()
  const { data: uploads, isLoading } = useQuery({
    queryKey: ['uploadHistory'],
    queryFn: getUploadHistory,
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteUpload(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['uploadHistory'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })

  const [confirmId, setConfirmId] = useState<number | null>(null)

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-2">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-10 bg-gray-100 rounded" />
        ))}
      </div>
    )
  }

  if (!uploads || uploads.length === 0) {
    return (
      <div className="text-center py-8">
        <p className="text-sm text-gray-500">No uploads yet.</p>
      </div>
    )
  }

  function handleDelete(id: number) {
    deleteMutation.mutate(id)
    setConfirmId(null)
  }

  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50">
            <th className="py-2 px-4 text-left text-xs font-medium text-gray-500">File</th>
            <th className="py-2 px-4 text-left text-xs font-medium text-gray-500">Date Range</th>
            <th className="py-2 px-4 text-left text-xs font-medium text-gray-500">Rows</th>
            <th className="py-2 px-4 text-left text-xs font-medium text-gray-500">Uploaded</th>
            <th className="py-2 px-4 text-right text-xs font-medium text-gray-500" />
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {uploads.map((u: CsvUpload) => (
            <tr key={u.id} className="hover:bg-gray-50">
              <td className="py-2 px-4 text-gray-700">{u.filename}</td>
              <td className="py-2 px-4 text-gray-500 text-xs">
                {u.week_start_date && u.week_end_date
                  ? `${u.week_start_date} — ${u.week_end_date}`
                  : '—'}
              </td>
              <td className="py-2 px-4 text-gray-700">{u.row_count}</td>
              <td className="py-2 px-4 text-gray-500 text-xs">{formatDate(u.uploaded_at)}</td>
              <td className="py-2 px-4 text-right">
                {confirmId === u.id ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="text-xs text-gray-500">Delete?</span>
                    <button
                      onClick={() => handleDelete(u.id)}
                      disabled={deleteMutation.isPending}
                      className="text-xs text-red-600 font-medium hover:text-red-800"
                    >
                      Yes
                    </button>
                    <button
                      onClick={() => setConfirmId(null)}
                      className="text-xs text-gray-500 hover:text-gray-700"
                    >
                      No
                    </button>
                  </span>
                ) : (
                  <button
                    onClick={() => setConfirmId(u.id)}
                    className="text-xs text-red-500 hover:text-red-700"
                  >
                    Delete
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
