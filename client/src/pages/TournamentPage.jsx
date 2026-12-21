import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Lock, Gavel, ArrowRight, Pencil } from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Spinner from '../components/Spinner';
import ResultsPage from './ResultsPage';
import TournamentSetupPage from './admin/TournamentSetupPage';
import AdminTeamsPage from './admin/AdminTeamsPage';
import AdminPlayersPage from './admin/AdminPlayersPage';

function StatusBadge({ status }) {
  if (status === 'Done') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
        <CheckCircle2 className="w-3 h-3" /> Done
      </span>
    );
  }
  if (status === 'Locked') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-500">
        <Lock className="w-3 h-3" /> Locked
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
      In progress
    </span>
  );
}

function StepLimitBar({
  label,
  current,
  limit,
  minToComplete,
  minMessage,
  completedAt,
  onSaveLimit,
  onMarkComplete,
  limitErrorLabel,
}) {
  const [editingLimit, setEditingLimit] = useState(false);
  const [limitInput, setLimitInput] = useState(String(limit));
  const [savingLimit, setSavingLimit] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    setLimitInput(String(limit));
  }, [limit]);

  const pct = limit > 0 ? Math.min(100, Math.round((current / limit) * 100)) : 0;
  const canComplete = current >= minToComplete;

  const handleLimitSubmit = async (e) => {
    e.preventDefault();
    setLocalError('');
    const num = Number(limitInput);
    if (!Number.isInteger(num) || num < 1) {
      setLocalError('Limit must be at least 1');
      return;
    }
    if (num < current) {
      setLocalError(limitErrorLabel);
      return;
    }
    setSavingLimit(true);
    try {
      await onSaveLimit(num);
      setEditingLimit(false);
    } catch (err) {
      setLocalError(err.message);
    } finally {
      setSavingLimit(false);
    }
  };

  const handleComplete = async () => {
    setCompleting(true);
    try {
      await onMarkComplete();
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-soft space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-extrabold text-[#0B1220]">
            {label}: <span className="font-mono">{current} / {limit}</span>
          </p>
          {!canComplete && (
            <p className="text-xs text-amber-700 font-medium">{minMessage}</p>
          )}
          {completedAt && (
            <p className="text-xs text-emerald-700 font-semibold inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Marked as complete
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!editingLimit ? (
            <button
              type="button"
              onClick={() => {
                setLocalError('');
                setLimitInput(String(limit));
                setEditingLimit(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-800"
            >
              <Pencil className="w-3.5 h-3.5" /> Edit limit
            </button>
          ) : (
            <form onSubmit={handleLimitSubmit} className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                value={limitInput}
                onChange={(e) => {
                  setLimitInput(e.target.value);
                  if (localError) setLocalError('');
                }}
                className="w-24 px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
              />
              <button
                type="submit"
                disabled={savingLimit}
                className="px-3 py-1.5 rounded-xl bg-[#0B1220] text-white text-xs font-bold disabled:opacity-60"
              >
                {savingLimit ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingLimit(false);
                  setLocalError('');
                }}
                className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
            </form>
          )}

          {!completedAt && (
            <button
              type="button"
              onClick={handleComplete}
              disabled={!canComplete || completing}
              className="px-4 py-2 rounded-xl bg-[#F5B301] hover:brightness-95 text-[#0B1220] text-xs font-extrabold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {completing ? 'Saving...' : 'Mark as complete'}
            </button>
          )}
        </div>
      </div>

      {localError && <p className="text-xs font-semibold text-rose-600">{localError}</p>}

      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
        <div
          className="h-full bg-[#F5B301] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function TournamentPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'admin';

  const [tournament, setTournament] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeStep, setActiveStep] = useState(1);

  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get('/tournaments/active');
      setTournament(data.tournament);
      setStats(data.stats);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (!isAdmin) {
    return <ResultsPage />;
  }

  if (loading) return <Spinner label="Loading tournament..." />;

  const hasTournament = Boolean(tournament?._id);
  const captainsCount = stats?.teams ?? 0;
  const playersCount = stats?.playersTotal ?? 0;
  const captainsLimit = tournament?.totalTeams ?? 0;
  const playersLimit = tournament?.totalPlayers ?? 0;
  const perTeam = tournament?.maxSquadSize || tournament?.minSquadSize || 1;
  const minPlayersNeeded = captainsLimit * perTeam;

  const captainsDone =
    Boolean(tournament?.captainsCompletedAt) ||
    (captainsLimit > 0 && captainsCount >= captainsLimit);
  const playersDone =
    Boolean(tournament?.playersCompletedAt) ||
    (playersLimit > 0 && playersCount >= playersLimit);
  const auctionUnlocked = hasTournament && captainsDone && playersDone;
  const auctionDone = stats?.auctionStatus === 'completed';

  const steps = [
    {
      num: 1,
      label: 'Setup',
      status: hasTournament ? 'Done' : 'In progress',
      locked: false,
    },
    {
      num: 2,
      label: 'Captains',
      status: !hasTournament ? 'Locked' : captainsDone ? 'Done' : 'In progress',
      locked: !hasTournament,
    },
    {
      num: 3,
      label: 'Players',
      status: !hasTournament ? 'Locked' : playersDone ? 'Done' : 'In progress',
      locked: !hasTournament,
    },
    {
      num: 4,
      label: 'Auction',
      status: !auctionUnlocked ? 'Locked' : auctionDone ? 'Done' : 'In progress',
      locked: !auctionUnlocked,
    },
    {
      num: 5,
      label: 'Results',
      status: auctionDone ? 'Done' : 'Locked',
      locked: !auctionDone,
    },
  ];

  const handleSaveLimit = async (payload) => {
    try {
      const { data } = await api.patch(`/tournaments/${tournament._id}/limits`, payload);
      setTournament(data.tournament);
      toast.success('Limit updated');
    } catch (err) {
      const msg = getErrorMessage(err);
      toast.error(msg);
      throw new Error(msg);
    }
  };

  const handleMarkComplete = async (stepName) => {
    try {
      const { data } = await api.patch(`/tournaments/${tournament._id}/complete-step`, {
        step: stepName,
      });
      setTournament(data.tournament);
      toast.success(`${stepName === 'captains' ? 'Captains' : 'Players'} marked as complete!`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      {hasTournament && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-amber-600">
              Current Tournament
            </p>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1220]">
              {tournament.name}
            </h1>
          </div>
        </div>
      )}

      {/* 5-step progress bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 bg-white rounded-2xl border border-slate-200 p-2.5 shadow-soft">
        {steps.map((s) => {
          const isActive = activeStep === s.num;
          return (
            <button
              key={s.num}
              type="button"
              disabled={s.locked}
              onClick={() => setActiveStep(s.num)}
              className={`text-left px-3.5 py-2.5 rounded-xl border transition flex flex-col gap-1.5 ${
                s.locked
                  ? 'bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed'
                  : isActive
                  ? 'bg-[#0B1220] text-white border-[#0B1220] shadow-sm'
                  : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-extrabold ${
                    isActive ? 'text-[#F5B301]' : 'text-slate-500'
                  }`}
                >
                  {s.num}. {s.label}
                </span>
              </div>
              <StatusBadge status={s.status} />
            </button>
          );
        })}
      </div>

      {activeStep === 1 && (
        <TournamentSetupPage
          key={tournament?._id || 'new'}
          onSaved={() => {
            refresh();
          }}
        />
      )}

      {activeStep === 2 && hasTournament && (
        <div className="space-y-6">
          <StepLimitBar
            label="Captains registered"
            current={captainsCount}
            limit={captainsLimit}
            minToComplete={captainsLimit}
            minMessage={`You need at least ${captainsLimit} captains to complete this step (you have ${captainsCount})`}
            completedAt={captainsDone}
            limitErrorLabel="Delete some captains first"
            onSaveLimit={(num) => handleSaveLimit({ totalTeams: num })}
            onMarkComplete={() => handleMarkComplete('captains')}
          />
          <AdminTeamsPage onChanged={refresh} />
        </div>
      )}

      {activeStep === 3 && hasTournament && (
        <div className="space-y-6">
          <StepLimitBar
            label="Players registered"
            current={playersCount}
            limit={playersLimit}
            minToComplete={minPlayersNeeded}
            minMessage={`You need at least ${minPlayersNeeded} players to fill all teams (you have ${playersCount})`}
            completedAt={playersDone}
            limitErrorLabel="Delete some players first"
            onSaveLimit={(num) => handleSaveLimit({ totalPlayers: num })}
            onMarkComplete={() => handleMarkComplete('players')}
          />
          <AdminPlayersPage onChanged={refresh} />
        </div>
      )}

      {activeStep === 4 && auctionUnlocked && (
        <div className="bg-[#0B1220] text-white rounded-3xl p-8 sm:p-10 text-center space-y-4 shadow-elevated">
          <div className="w-14 h-14 rounded-2xl bg-[#F5B301] text-[#0B1220] flex items-center justify-center mx-auto">
            <Gavel className="w-7 h-7" />
          </div>
          <h2 className="text-2xl font-extrabold">Ready for Live Auction</h2>
          <p className="text-sm text-slate-300 max-w-md mx-auto">
            Both Captains and Players steps are complete. Open the live auction room to start
            bidding.
          </p>
          <Link
            to="/auction"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#F5B301] hover:brightness-95 text-[#0B1220] font-extrabold text-sm"
          >
            Open Live Auction <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      )}

      {activeStep === 5 && auctionDone && <ResultsPage />}
    </div>
  );
}
