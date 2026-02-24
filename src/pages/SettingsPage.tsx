import { useState, useEffect, useCallback } from 'react'
import {
  getSettings,
  updateSettings,
  testConnection,
  testMixpanelConnection,
  triggerSync,
  getSyncStatus,
  exportData,
} from '../api/client'
import { useToast } from '../contexts/ToastContext'

export default function SettingsPage() {
  const [apiToken, setApiToken] = useState('')
  const [hasExistingToken, setHasExistingToken] = useState(false)
  const [workspaceSlug, setWorkspaceSlug] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [syncStatus, setSyncStatus] = useState<string>('idle')
  const [lastSynced, setLastSynced] = useState<string | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [exporting, setExporting] = useState(false)

  const [mixpanelUsername, setMixpanelUsername] = useState('')
  const [mixpanelSecret, setMixpanelSecret] = useState('')
  const [hasExistingMixpanelSecret, setHasExistingMixpanelSecret] = useState(false)
  const [showMixpanelSecret, setShowMixpanelSecret] = useState(false)
  const [mixpanelProjectId, setMixpanelProjectId] = useState('')
  const [testingMixpanel, setTestingMixpanel] = useState(false)
  const [mixpanelTestResult, setMixpanelTestResult] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const { toast } = useToast()

  // Load settings on mount
  useEffect(() => {
    getSettings().then(s => {
      // Don't load masked token into the field — just show that one exists
      if (s.apiToken) {
        setHasExistingToken(true)
      }
      setWorkspaceSlug(s.workspaceSlug || '')
      setMixpanelUsername(s.mixpanelUsername || '')
      if (s.mixpanelSecret) setHasExistingMixpanelSecret(true)
      setMixpanelProjectId(s.mixpanelProjectId || '')
    })
    getSyncStatus().then(s => {
      setSyncStatus(s.status)
      setLastSynced(s.lastSynced)
      setSyncError(s.error)
    })
  }, [])

  // Save settings
  async function handleSave() {
    setSaving(true)
    setSaveMsg(null)
    try {
      // Only send apiToken/mixpanelSecret if user entered new ones
      const payload: Parameters<typeof updateSettings>[0] = {
        workspaceSlug,
        mixpanelUsername,
        mixpanelProjectId,
      }
      if (apiToken.trim()) {
        payload.apiToken = apiToken
      }
      if (mixpanelSecret.trim()) {
        payload.mixpanelSecret = mixpanelSecret
      }
      await updateSettings(payload)
      if (apiToken.trim()) {
        setHasExistingToken(true)
        setApiToken('')
      }
      if (mixpanelSecret.trim()) {
        setHasExistingMixpanelSecret(true)
        setMixpanelSecret('')
      }
      setSaveMsg({ type: 'ok', text: 'Settings saved' })
      toast('success', 'Settings saved')
    } catch (err: any) {
      setSaveMsg({ type: 'err', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  // Test connection
  async function handleTest() {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await testConnection()
      if (res.connected) {
        setTestResult({ type: 'ok', text: `Connected as ${res.user}` })
      } else {
        setTestResult({ type: 'err', text: res.error || 'Connection failed' })
      }
    } catch (err: any) {
      setTestResult({ type: 'err', text: err.message })
    } finally {
      setTesting(false)
    }
  }

  // Poll sync status
  const pollSync = useCallback(async () => {
    const s = await getSyncStatus()
    setSyncStatus(s.status)
    setLastSynced(s.lastSynced)
    setSyncError(s.error)
    return s.status
  }, [])

  // Trigger sync
  async function handleSync() {
    setSyncing(true)
    setSyncError(null)
    try {
      await triggerSync()
      // Poll until done
      const poll = async () => {
        const status = await pollSync()
        if (status === 'syncing') {
          setTimeout(poll, 1000)
        } else {
          setSyncing(false)
          if (status === 'idle') toast('success', 'Sync complete')
          else if (status === 'error') toast('error', 'Sync failed')
        }
      }
      setTimeout(poll, 1000)
    } catch (err: any) {
      setSyncError(err.message)
      setSyncing(false)
    }
  }

  return (
    <div className="p-6 max-w-2xl">
      <h1 className="text-2xl font-bold text-gray-900">Settings</h1>

      {/* API Token */}
      <section className="mt-8">
        <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Shortcut API</h2>

        <div className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">API Token</label>
            {hasExistingToken && !apiToken && (
              <p className="text-xs text-emerald-600 mb-1">Token saved. Enter a new token below to replace it.</p>
            )}
            <div className="flex gap-2">
              <input
                type={showToken ? 'text' : 'password'}
                value={apiToken}
                onChange={e => setApiToken(e.target.value)}
                placeholder={hasExistingToken ? 'Enter new token to replace existing' : 'Enter your Shortcut API token'}
                className="flex-1 px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent"
              />
              <button
                onClick={() => setShowToken(!showToken)}
                className="px-3 py-2 text-sm text-gray-500 border border-gray-300 rounded-md hover:bg-gray-50"
              >
                {showToken ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Workspace Slug</label>
            <input
              type="text"
              value={workspaceSlug}
              onChange={e => setWorkspaceSlug(e.target.value)}
              placeholder="e.g. pivotalimport"
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent"
            />
          </div>

          <div className="flex gap-3 items-center">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button
              onClick={handleTest}
              disabled={testing}
              className="px-4 py-2 border border-gray-300 text-sm font-medium rounded-md hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              {testing ? 'Testing...' : 'Test Connection'}
            </button>

            {saveMsg && (
              <span className={`text-sm ${saveMsg.type === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>
                {saveMsg.text}
              </span>
            )}
            {testResult && (
              <span className={`text-sm ${testResult.type === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>
                {testResult.type === 'ok' ? '✓ ' : '✗ '}{testResult.text}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Mixpanel */}
      <section className="mt-10">
        <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Mixpanel Analytics</h2>

        <div className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Service Account Username</label>
            <input
              type="text"
              value={mixpanelUsername}
              onChange={e => setMixpanelUsername(e.target.value)}
              placeholder="e.g. username.1234.mp-service-account"
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Service Account Secret</label>
            {hasExistingMixpanelSecret && !mixpanelSecret && (
              <p className="text-xs text-emerald-600 mb-1">Secret saved. Enter a new one below to replace it.</p>
            )}
            <div className="flex gap-2">
              <input
                type={showMixpanelSecret ? 'text' : 'password'}
                value={mixpanelSecret}
                onChange={e => setMixpanelSecret(e.target.value)}
                placeholder={hasExistingMixpanelSecret ? 'Enter new secret to replace existing' : 'Enter service account secret'}
                className="flex-1 px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent"
              />
              <button
                onClick={() => setShowMixpanelSecret(!showMixpanelSecret)}
                className="px-3 py-2 text-sm text-gray-500 border border-gray-300 rounded-md hover:bg-gray-50"
              >
                {showMixpanelSecret ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Project ID</label>
            <input
              type="text"
              value={mixpanelProjectId}
              onChange={e => setMixpanelProjectId(e.target.value)}
              placeholder="e.g. 123456"
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent"
            />
          </div>

          <div className="flex gap-3 items-center">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button
              onClick={async () => {
                setTestingMixpanel(true)
                setMixpanelTestResult(null)
                try {
                  const res = await testMixpanelConnection()
                  if (res.connected) {
                    setMixpanelTestResult({ type: 'ok', text: 'Connected' })
                  } else {
                    setMixpanelTestResult({ type: 'err', text: res.error || 'Connection failed' })
                  }
                } catch (err: any) {
                  setMixpanelTestResult({ type: 'err', text: err.message })
                } finally {
                  setTestingMixpanel(false)
                }
              }}
              disabled={testingMixpanel}
              className="px-4 py-2 border border-gray-300 text-sm font-medium rounded-md hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              {testingMixpanel ? 'Testing...' : 'Test Mixpanel'}
            </button>
            {mixpanelTestResult && (
              <span className={`text-sm ${mixpanelTestResult.type === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>
                {mixpanelTestResult.type === 'ok' ? '✓ ' : '✗ '}{mixpanelTestResult.text}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Sync */}
      <section className="mt-10">
        <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Data Sync</h2>

        <div className="mt-4 bg-white border border-gray-200 rounded-lg p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-700">
                Status:{' '}
                <span className={`font-medium ${
                  syncStatus === 'syncing' ? 'text-blue-600' :
                  syncStatus === 'error' ? 'text-red-600' :
                  'text-gray-600'
                }`}>
                  {syncing ? 'Syncing...' : syncStatus}
                </span>
              </p>
              {lastSynced && (
                <p className="text-xs text-gray-400 mt-1">
                  Last synced: {new Date(lastSynced).toLocaleString()}
                </p>
              )}
              {syncError && (
                <p className="text-xs text-red-500 mt-1">{syncError}</p>
              )}
            </div>
            <button
              onClick={handleSync}
              disabled={syncing}
              className="px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              {syncing ? (
                <span className="flex items-center gap-2">
                  <span className="inline-block w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Syncing
                </span>
              ) : (
                'Sync Now'
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Export */}
      <section className="mt-10">
        <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Data Export</h2>

        <div className="mt-4 bg-white border border-gray-200 rounded-lg p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-700">Export all data as JSON</p>
              <p className="text-xs text-gray-400 mt-1">
                Includes time entries, uploads, estimates, and cached Shortcut data.
              </p>
            </div>
            <button
              onClick={async () => {
                setExporting(true)
                try {
                  await exportData()
                  toast('success', 'Export downloaded')
                } catch (err) {
                  toast('error', err instanceof Error ? err.message : 'Export failed')
                } finally {
                  setExporting(false)
                }
              }}
              disabled={exporting}
              className="px-4 py-2 border border-gray-300 text-sm font-medium rounded-md hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              {exporting ? 'Exporting...' : 'Export Data'}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
