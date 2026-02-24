import { BrowserRouter, Routes, Route } from 'react-router-dom'
import AppShell from './components/layout/AppShell'
import DashboardPage from './pages/DashboardPage'
import TeamDashboardPage from './pages/TeamDashboardPage'
import AllTeamsPage from './pages/AllTeamsPage'
import EpicDetailPage from './pages/EpicDetailPage'
import DeveloperViewPage from './pages/DeveloperViewPage'
import MonthlyAnalysisPage from './pages/MonthlyAnalysisPage'
import UploadPage from './pages/UploadPage'
import SettingsPage from './pages/SettingsPage'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/all-teams" element={<AllTeamsPage />} />
          <Route path="/team/:groupId" element={<TeamDashboardPage />} />
          <Route path="/epic/:epicId" element={<EpicDetailPage />} />
          <Route path="/developer/:name" element={<DeveloperViewPage />} />
          <Route path="/monthly" element={<MonthlyAnalysisPage />} />
          <Route path="/upload" element={<UploadPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
