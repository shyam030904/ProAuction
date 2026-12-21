import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Trophy, Calendar, Users, Trash2, ArrowRight, Plus } from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { useToast } from '../context/ToastContext';
import { formatDate } from '../utils/format';
import Spinner from '../components/Spinner';
import DemoTools from '../components/DemoTools';

function getTournamentStatus(t) {
  if (t.auctionStatus === 'completed') {
    return { label: 'Completed', cls: 'bg-emerald-100 text-emerald-800' };
  }
  if (t.auctionStatus === 'live' || t.auctionStatus === 'paused') {
    return { label: 'Auction live', cls: 'bg-amber-100 text-amber-800' };
  }
  if (t.captainsCompletedAt && t.playersCompletedAt) {
    return { label: 'Auction live', cls: 'bg-amber-100 text-amber-800' };
  }
  if (t.captainsCount > 0 || t.playersCount > 0) {
    return { label: 'Registration', cls: 'bg-sky-100 text-sky-800' };
  }
  return { label: 'Setup', cls: 'bg-slate-100 text-slate-700' };
}

export default function MyTournamentsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [tournaments, setTournaments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/tournaments');
      setTournaments(data.tournaments || []);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleOpen = async (t) => {
    setBusyId(t._id);
    try {
      await api.post(`/tournaments/${t._id}/activate`);
      navigate('/tournament');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (t) => {
    if (!window.confirm(`Delete "${t.name}" and all its teams, players, and bids?`)) {
      return;
    }
    setBusyId(t._id);
    try {
      await api.delete(`/tournaments/${t._id}`);
      toast.success('Tournament deleted');
      await load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <Spinner label="Loading your tournaments..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0B1220]">My Tournaments</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Select a tournament to open or manage
          </p>
        </div>
        <Link
          to="/tournament"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5B301] hover:brightness-95 text-[#0B1220] font-bold text-sm"
        >
          <Plus className="w-4 h-4" /> Create Tournament
        </Link>
      </div>

      <DemoTools onUpdated={load} />

      {tournaments.length === 0 ? (
        <div className="bg-card-surface p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#0B1220] text-[#F5B301] flex items-center justify-center mx-auto">
            <Trophy className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-[#0B1220]">No tournaments yet</h2>
            <p className="text-sm text-slate-500 mt-1">
              Create your first tournament to start setting up captains, players, and live bidding.
            </p>
          </div>
          <Link
            to="/tournament"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F5B301] hover:brightness-95 text-[#0B1220] font-bold text-sm"
          >
            <Plus className="w-4 h-4" /> Create Tournament
          </Link>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {tournaments.map((t) => {
            const status = getTournamentStatus(t);
            const isDemo = String(t.name || '').startsWith('[DEMO]');
            const busy = busyId === t._id;
            return (
              <div
                key={t._id}
                className={`bg-card-surface p-6 flex flex-col justify-between gap-5 transition-all ${
                  t.isActive
                    ? 'ring-2 ring-[#F5B301] border-[#F5B301]'
                    : 'hover:shadow-elevated'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${status.cls}`}
                      >
                        {status.label}
                      </span>
                      {isDemo && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-slate-900 text-[#F5B301]">
                          DEMO
                        </span>
                      )}
                      {t.isActive && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-[#F5B301] text-[#0B1220]">
                          Active
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <h2 className="text-lg font-extrabold text-[#0B1220] leading-snug">
                      {t.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                      <span className="font-semibold text-slate-700">{t.sport}</span>
                      {t.date && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          {formatDate(t.date)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-50">
                      <p className="text-slate-500 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> Captains
                      </p>
                      <p className="font-mono font-extrabold text-[#0B1220] mt-0.5">
                        {t.captainsCount} / {t.totalTeams}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50">
                      <p className="text-slate-500">Players</p>
                      <p className="font-mono font-extrabold text-[#0B1220] mt-0.5">
                        {t.playersCount} / {t.totalPlayers}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleOpen(t)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0B1220] hover:bg-slate-800 text-white text-xs font-bold transition disabled:opacity-60"
                  >
                    Open <ArrowRight className="w-3.5 h-3.5 text-[#F5B301]" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDelete(t)}
                    className="inline-flex items-center justify-center gap-1 px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
