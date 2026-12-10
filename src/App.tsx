import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { AccountTokenPage } from './pages/AccountTokenPage'
import { ArchivePage } from './pages/ArchivePage'
import { AdminPage } from './pages/AdminPage'
import { ChatPage } from './pages/ChatPage'
import { DashboardPage } from './pages/DashboardPage'
import { FriendliesPage } from './pages/FriendliesPage'
import { FriendlyInvitePage } from './pages/FriendlyInvitePage'
import { JoinPage } from './pages/JoinPage'
import { ResultsPage } from './pages/ResultsPage'
import { PlayerPage } from './pages/PlayerPage'
import { TeamPage } from './pages/TeamPage'
import { TeamDashboardPage } from './pages/TeamDashboardPage'
import { TeamDetailPage } from './pages/TeamDetailPage'
import { TeamJoinPage } from './pages/TeamJoinPage'
import { TournamentsPage } from './pages/TournamentsPage'

function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/dashboard" element={<Navigate to="/" replace />} />
        <Route path="/matches" element={<Navigate to="/" replace />} />
        <Route path="/friendlies" element={<FriendliesPage />} />
        <Route path="/friendlies/invite/:token" element={<FriendlyInvitePage />} />
        <Route path="/team-dashboard" element={<TeamDashboardPage />} />
        <Route path="/team/join/:token" element={<TeamJoinPage />} />
        <Route path="/team/:teamName" element={<TeamDetailPage />} />
        <Route path="/results" element={<ResultsPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/team" element={<TeamPage />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="/player" element={<PlayerPage />} />
        <Route path="/tournaments" element={<TournamentsPage />} />
        <Route path="/archive" element={<ArchivePage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/reset-password" element={<AccountTokenPage mode="reset" />} />
        <Route path="/verify-email" element={<AccountTokenPage mode="verify" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default App
