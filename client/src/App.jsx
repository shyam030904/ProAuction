import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import HomePage from './pages/HomePage';
import HowItWorksPage from './pages/HowItWorksPage';
import MyTournamentsPage from './pages/MyTournamentsPage';
import LoginPage from './pages/LoginPage';
import RegisterPlayerPage from './pages/RegisterPlayerPage';
import TournamentPage from './pages/TournamentPage';
import TeamHubPage from './pages/TeamHubPage';
import TeamDetailPage from './pages/TeamDetailPage';
import AuctionRoomPage from './pages/AuctionRoomPage';
import WatchAuctionPage from './pages/WatchAuctionPage';
import DisplayModePage from './pages/DisplayModePage';
import JoinCaptainPage from './pages/JoinCaptainPage';
import CaptainRegisterPage from './pages/CaptainRegisterPage';

function AuthenticatedPage({ children, roles }) {
  return (
    <ProtectedRoute roles={roles}>
      <Layout>{children}</Layout>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <Routes>
      {/* Entry: Big Dashboard with Centered Login Section */}
      <Route path="/" element={<LoginPage />} />
      <Route path="/login" element={<LoginPage />} />

      {/* Standalone full-screen projector view, public watch room, captain join, & player registration */}
      <Route path="/display" element={<DisplayModePage />} />
      <Route path="/watch/:tournamentId" element={<WatchAuctionPage />} />
      <Route path="/join/:token" element={<JoinCaptainPage />} />
      <Route path="/captain-register/:token" element={<CaptainRegisterPage />} />
      <Route path="/player-register/:token" element={<RegisterPlayerPage />} />
      <Route path="/register" element={<RegisterPlayerPage />} />

      {/* Post-login 4-option shell: Overview, Tournament, Team, Auction */}
      <Route
        path="/overview"
        element={
          <AuthenticatedPage>
            <HomePage />
          </AuthenticatedPage>
        }
      />
      <Route
        path="/how-it-works"
        element={
          <AuthenticatedPage>
            <HowItWorksPage />
          </AuthenticatedPage>
        }
      />
      <Route
        path="/my-tournaments"
        element={
          <AuthenticatedPage>
            <MyTournamentsPage />
          </AuthenticatedPage>
        }
      />
      <Route
        path="/tournament"
        element={
          <AuthenticatedPage>
            <TournamentPage />
          </AuthenticatedPage>
        }
      />
      <Route
        path="/team"
        element={
          <AuthenticatedPage>
            <TeamHubPage />
          </AuthenticatedPage>
        }
      />
      <Route
        path="/team/:id"
        element={
          <AuthenticatedPage>
            <TeamDetailPage />
          </AuthenticatedPage>
        }
      />
      <Route
        path="/auction"
        element={
          <AuthenticatedPage>
            <AuctionRoomPage />
          </AuthenticatedPage>
        }
      />
      <Route
        path="/auction/:tournamentId"
        element={
          <AuthenticatedPage>
            <AuctionRoomPage />
          </AuthenticatedPage>
        }
      />

      {/* Legacy route redirects */}
      <Route path="/teams" element={<Navigate to="/team" replace />} />
      <Route path="/teams/:id" element={<Navigate to="/team" replace />} />
      <Route path="/results" element={<Navigate to="/tournament" replace />} />
      <Route path="/admin/*" element={<Navigate to="/tournament" replace />} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
