import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import CsvUploader from '../components/csv/CsvUploader'
import UploadHistory from '../components/csv/UploadHistory'
import { previewCsv, uploadCsv } from '../api/client'
import { useToast } from '../contexts/ToastContext'
import type { CsvParseResult, CsvUploadResult } from '../types/csv'

type UploadState = 'idle' | 'previewing' | 'previewed' | 'uploading' | 'success' | 'error'

export default function UploadPage() {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<CsvParseResult | null>(null)
  const [uploadResult, setUploadResult] = useState<CsvUploadResult | null>(null)
  const [state, setState] = useState<UploadState>('idle')
  const [error, setError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const { toast } = useToast()

  async function handleFileSelect(f: File) {
    setFile(f)
    setPreview(null)
    setUploadResult(null)
    setError(null)
    setState('previewing')

    try {
      const result = await previewCsv(f)
      setPreview(result)
      setState('previewed')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to preview CSV')
      setState('error')
    }
  }

  function handleRemove() {
    setFile(null)
    setPreview(null)
    setUploadResult(null)
    setError(null)
    setState('idle')
  }

  async function handleUpload() {
    if (!file) return
    setState('uploading')
    setError(null)

    try {
      const result = await uploadCsv(file)
      setUploadResult(result)
      setState('success')
      toast('success', `Uploaded ${result.totalHours} hours across ${result.rowsInserted} entries`)
      queryClient.invalidateQueries({ queryKey: ['uploadHistory'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed')
      setState('error')
    }
  }

  function handleReset() {
    setFile(null)
    setPreview(null)
    setUploadResult(null)
    setError(null)
    setState('idle')
  }

  return (
    <div className="p-6 max-w-5xl">
      <h1 className="text-2xl font-bold text-gray-900">Upload CSV</h1>
      <p className="mt-1 text-sm text-gray-500">
        Upload a weekly time-tracking CSV to import hours into the system.
      </p>

      <div className="mt-6">
        <CsvUploader
          file={file}
          onFileSelect={handleFileSelect}
          onRemove={handleRemove}
          disabled={state === 'previewing' || state === 'uploading'}
        />
      </div>

      {state === 'previewing' && (
        <div className="mt-6 flex items-center gap-2 text-sm text-gray-500">
          <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          Parsing CSV...
        </div>
      )}

      {error && (
        <div className="mt-6 rounded-lg bg-red-50 border border-red-200 p-4">
          <p className="text-sm text-red-700">{error}</p>
          {state === 'error' && (
            <button onClick={handleReset} className="mt-2 text-sm text-red-600 underline hover:text-red-800">
              Try another file
            </button>
          )}
        </div>
      )}

      {preview && state !== 'success' && <PreviewSection preview={preview} />}

      {preview && state === 'previewed' && preview.errors.length === 0 && (
        <div className="mt-6">
          <button
            onClick={handleUpload}
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors"
          >
            Upload {preview.totalRows} rows
          </button>
        </div>
      )}

      {state === 'uploading' && (
        <div className="mt-6 flex items-center gap-2 text-sm text-gray-500">
          <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          Uploading...
        </div>
      )}

      {state === 'success' && uploadResult && (
        <SuccessSection result={uploadResult} onReset={handleReset} />
      )}

      {/* Upload History */}
      <div className="mt-10">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Upload History</h2>
        <UploadHistory />
      </div>
    </div>
  )
}

function PreviewSection({ preview }: { preview: CsvParseResult }) {
  return (
    <div className="mt-6 space-y-4">
      {/* Stats bar */}
      <div className="flex flex-wrap gap-4">
        <Stat label="Rows" value={String(preview.totalRows)} />
        <Stat label="Total Hours" value={String(preview.totalHours)} highlight />
        {preview.dateRange && (
          <Stat label="Date range" value={`${preview.dateRange.start} — ${preview.dateRange.end}`} />
        )}
        <Stat label="Developers" value={String(preview.developerNames.length)} />
      </div>

      {/* Hours by developer */}
      {preview.hoursByDeveloper && Object.keys(preview.hoursByDeveloper).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(preview.hoursByDeveloper)
            .filter(([, h]) => h > 0)
            .sort(([, a], [, b]) => b - a)
            .map(([dev, hours]) => (
              <span key={dev} className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 rounded-full px-2.5 py-1 text-xs font-medium">
                {dev}: {hours}h
              </span>
            ))}
        </div>
      )}

      {/* Warnings */}
      {preview.warnings.length > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
          <p className="text-xs font-medium text-amber-800 mb-1">Warnings ({preview.warnings.length})</p>
          <ul className="text-xs text-amber-700 space-y-0.5 max-h-32 overflow-y-auto">
            {preview.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Errors */}
      {preview.errors.length > 0 && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-3">
          <p className="text-xs font-medium text-red-800 mb-1">Errors ({preview.errors.length})</p>
          <ul className="text-xs text-red-700 space-y-0.5">
            {preview.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Preview table */}
      {preview.rows.length > 0 && (
        <div>
          <p className="text-xs text-gray-500 mb-2">
            Preview (first {preview.rows.length} row{preview.rows.length !== 1 ? 's' : ''})
          </p>
          <div className="overflow-x-auto border border-gray-200 rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="py-2 px-3 text-left font-medium text-gray-500">Date</th>
                  <th className="py-2 px-3 text-left font-medium text-gray-500">Story ID</th>
                  <th className="py-2 px-3 text-left font-medium text-gray-500">Description</th>
                  {preview.developerNames.map(dev => (
                    <th
                      key={dev}
                      className="py-2 px-3 text-left font-medium text-indigo-700 bg-indigo-50"
                    >
                      {dev}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {preview.rows.map((row, i) => (
                  <tr key={i} className="hover:bg-gray-50">
                    <td className="py-2 px-3 text-gray-700 whitespace-nowrap">{row.date}</td>
                    <td className="py-2 px-3 text-gray-700">{row.storyId ?? '—'}</td>
                    <td className="py-2 px-3 text-gray-700 max-w-[200px] truncate">{row.description}</td>
                    {preview.developerNames.map(dev => (
                      <td
                        key={dev}
                        className={`py-2 px-3 bg-indigo-50/50 ${
                          row.developerHours[dev] ? 'text-gray-900 font-medium' : 'text-gray-300'
                        }`}
                      >
                        {row.developerHours[dev] ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

function SuccessSection({ result, onReset }: { result: CsvUploadResult; onReset: () => void }) {
  return (
    <div className="mt-6 rounded-lg bg-green-50 border border-green-200 p-5">
      <div className="flex items-center gap-2 mb-3">
        <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
        <h3 className="text-sm font-semibold text-green-800">Upload successful</h3>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
        <dt className="text-green-700">Total hours</dt>
        <dd className="text-green-900 font-bold text-base">{result.totalHours}</dd>
        <dt className="text-green-700">Entries inserted</dt>
        <dd className="text-green-900 font-medium">{result.rowsInserted}</dd>
        {result.dateRange && (
          <>
            <dt className="text-green-700">Date range</dt>
            <dd className="text-green-900 font-medium">{result.dateRange.start} — {result.dateRange.end}</dd>
          </>
        )}
        <dt className="text-green-700">Developers</dt>
        <dd className="text-green-900 font-medium">{result.developerNames.join(', ')}</dd>
      </dl>
      {/* Per-developer breakdown */}
      {result.hoursByDeveloper && Object.keys(result.hoursByDeveloper).length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(result.hoursByDeveloper)
            .filter(([, h]) => h > 0)
            .sort(([, a], [, b]) => b - a)
            .map(([dev, hours]) => (
              <span key={dev} className="inline-flex items-center gap-1 bg-green-100 text-green-800 rounded-full px-2.5 py-1 text-xs font-medium">
                {dev}: {hours}h
              </span>
            ))}
        </div>
      )}
      <button
        onClick={onReset}
        className="mt-4 px-4 py-2 text-sm font-medium text-green-700 bg-green-100 rounded-lg hover:bg-green-200 transition-colors"
      >
        Upload another file
      </button>
    </div>
  )
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`rounded-lg px-3 py-2 ${highlight ? 'bg-indigo-50 border border-indigo-200' : 'bg-gray-50'}`}>
      <p className={`text-xs ${highlight ? 'text-indigo-600' : 'text-gray-500'}`}>{label}</p>
      <p className={`text-sm font-medium ${highlight ? 'text-indigo-900 font-bold' : 'text-gray-900'}`}>{value}</p>
    </div>
  )
}
