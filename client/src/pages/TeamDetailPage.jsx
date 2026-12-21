import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, History } from 'lucide-react';
import api from '../api/client';
import { formatMoney, ROLE_BADGE_CLASSES } from '../utils/format';
import Avatar from '../components/Avatar';
import Spinner from '../components/Spinner';
import BidHistoryModal from '../components/BidHistoryModal';

export default function TeamDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [bidPlayerId, setBidPlayerId] = useState(null);

  useEffect(() => {
    api
      .get(`/teams/${id}`)
      .then((res) => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <Spinner label="Loading team squad..." />;
  if (!data?.team) return <p className="text-center py-12 text-slate-500">Team not found.</p>;

  const { team, squad, totalSpent } = data;
  const tournament = team.tournamentId;

  return (
    <div className="space-y-6">
      <Link
        to="/team"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Teams
      </Link>

      <div
        className="relative overflow-hidden rounded-[26px] p-6 sm:p-9 text-white shadow-elevated"
        style={{
          background: `linear-gradient(135deg, ${team.color || '#0f172a'} 0%, #0B0F19 100%)`,
        }}
      >
        <div className="absolute inset-0 bg-stadium-grid opacity-40 pointer-events-none" />
        <div className="relative z-10 flex flex-wrap items-center gap-5">
          <Avatar
            src={team.logo}
            name={team.shortName || team.name}
            size="lg"
            color="rgba(255,255,255,0.2)"
            className="!border-2 !border-white/30"
          />
          <div className="flex-1 min-w-[200px]">
            <span className="text-[11px] uppercase tracking-[0.18em] font-bold text-white/75">
              {team.shortName} Franchise
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold mt-0.5">{team.name}</h1>
            <p className="text-white/80 text-sm mt-1">Captain: {team.ownerName || '—'}</p>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="bg-black/25 border border-white/15 rounded-2xl px-4 py-3 backdrop-blur-sm">
              <p className="text-[10px] uppercase tracking-wider text-white/70 font-bold">
                Remaining
              </p>
              <p className="text-lg sm:text-xl font-mono font-extrabold tabular-nums mt-0.5">
                {formatMoney(team.remainingPurse)}
              </p>
            </div>
            <div className="bg-black/25 border border-white/15 rounded-2xl px-4 py-3 backdrop-blur-sm">
              <p className="text-[10px] uppercase tracking-wider text-white/70 font-bold">
                Spent
              </p>
              <p className="text-lg sm:text-xl font-mono font-extrabold tabular-nums mt-0.5">
                {formatMoney(totalSpent)}
              </p>
            </div>
            <div className="bg-black/25 border border-white/15 rounded-2xl px-4 py-3 backdrop-blur-sm">
              <p className="text-[10px] uppercase tracking-wider text-white/70 font-bold">
                Players
              </p>
              <p className="text-lg sm:text-xl font-mono font-extrabold tabular-nums mt-0.5">
                {team.playersBought}/{tournament?.maxSquadSize || '—'}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-card-surface overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="font-extrabold text-slate-900">Squad Roster ({squad.length})</h2>
        </div>

        {squad.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-12">
            No players bought yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="text-left px-5 py-3">Player</th>
                  <th className="text-left px-4 py-3">Role</th>
                  <th className="text-left px-4 py-3">Cat</th>
                  <th className="text-left px-4 py-3">Area</th>
                  <th className="text-right px-4 py-3">Sold Price</th>
                  <th className="text-right px-5 py-3">Bid Log</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {squad.map((p) => (
                  <tr key={p._id} className="hover:bg-slate-50/80 transition">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar src={p.photo} name={p.name} size="sm" />
                        <span className="font-bold text-slate-900">{p.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          ROLE_BADGE_CLASSES[p.role] || 'bg-slate-100'
                        }`}
                      >
                        {p.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-extrabold">{p.category}</td>
                    <td className="px-4 py-3 text-slate-600">{p.area}</td>
                    <td className="px-4 py-3 text-right font-mono font-extrabold text-emerald-700 tabular-nums">
                      {formatMoney(p.soldPrice)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={() => setBidPlayerId(p._id)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 hover:text-amber-700"
                      >
                        <History className="w-3.5 h-3.5" /> View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <BidHistoryModal playerId={bidPlayerId} onClose={() => setBidPlayerId(null)} />
    </div>
  );
}
