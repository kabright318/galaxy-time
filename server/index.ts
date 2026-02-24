import express from 'express'
import cors from 'cors'
import path from 'path'
import { fileURLToPath } from 'url'
import { initializeDatabase } from './db.js'
import settingsRoutes from './routes/settings.js'
import shortcutRoutes from './routes/shortcut.js'
import csvRoutes from './routes/csv.js'
import reportsRoutes from './routes/reports.js'
import epicsRoutes from './routes/epics.js'
import searchRoutes from './routes/search.js'
import mixpanelRoutes from './routes/mixpanel.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
const PORT = process.env.PORT || 3001

// --- PASSWORD PROTECTION ---
const APP_PASSWORD = process.env.APP_PASSWORD
if (APP_PASSWORD) {
  app.use((req, res, next) => {
    // Skip auth for health check
    if (req.path === '/api/health') return next()
    const auth = req.headers.authorization
    if (!auth) {
      res.set('WWW-Authenticate', 'Basic realm="Login Required"')
      return res.status(401).send('Login required')
    }
    const [, pass] = Buffer.from(auth.split(' ')[1], 'base64').toString().split(':')
    if (pass === APP_PASSWORD) return next()
    res.set('WWW-Authenticate', 'Basic realm="Login Required"')
    return res.status(401).send('Wrong password')
  })
}

app.use(cors())
app.use(express.json())

// Initialize database
initializeDatabase()

// API Routes
app.use('/api/settings', settingsRoutes)
app.use('/api/shortcut', shortcutRoutes)
app.use('/api/csv', csvRoutes)
app.use('/api/reports', reportsRoutes)
app.use('/api/epics', epicsRoutes)
app.use('/api/search', searchRoutes)
app.use('/api/mixpanel', mixpanelRoutes)

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// Serve built frontend in production
const distPath = path.join(__dirname, '..', 'dist')
app.use(express.static(distPath))
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'))
})

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`)
})
