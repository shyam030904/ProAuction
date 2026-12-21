import { useEffect, useState } from 'react';
import { Trophy, Users, History, Ban, CheckCircle2, Wallet, Flame } from 'lucide-react';
import api from '../api/client';
import { formatMoney, ROLE_BADGE_CLASSES } from '../utils/format';
import Avatar from '../components/Avatar';
import Spinner from '../components/Spinner';
import BidHistoryModal from '../components/BidHistoryModal';

export default function ResultsPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('squads');
  const [bidPlayerId, setBidPlayerId] = useState(null);

  useEffect(() => {
    api
      .get('/results')
      .then((res) => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Spinner label="Loading auction results..." />;
  if (!data) return <p className="text-center py-12 text-slate-500">No results available.</p>;

  const { summary, teamSquads, unsoldPlayers, leaderboard } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-amber-600">
            Post-Auction Report
          </p>
          <h1 className="text-3xl font-extrabold text-slate-900 mt-0.5">
            Results & History
          </h1>
          <p className="text-sm text-slate-500 mt-1">{data.tournament?.name}</p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Players Sold', val: summary.soldCount, icon: CheckCircle2, color: 'text-emerald-600', bg: 'bg-emerald-100 text-emerald-700' },
          { label: 'Unsold', val: summary.unsoldCount, icon: Ban, color: 'text-rose-600', bg: 'bg-rose-100 text-rose-700' },
          { label: 'Total Spent', val: formatMoney(summary.totalSpentAllTeams), icon: Wallet, color: 'text-slate-900', bg: 'bg-slate-900 text-amber-400' },
          { label: 'Total Bids', val: summary.totalBids, icon: Flame, color: 'text-amber-600', bg: 'bg-amber-100 text-amber-700' },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-card-surface p-5 flex items-start justify-between">
              <div>
                <p className="text-[11px] text-slate-500 font-bold uppercase tracking-wider">
                  {k.label}
                </p>
                <p className={`text-2xl font-mono font-extrabold mt-2 tabular-nums ${k.color}`}>
                  {k.val}
                </p>
              </div>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${k.bg}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Pill Tabs */}
      <div className="inline-flex p-1 rounded-2xl bg-white border border-slate-200/80 shadow-soft overflow-x-auto max-w-full">
        {[
          { id: 'squads', label: 'Team Squads', icon: Users },
          { id: 'leaderboard', label: 'Top Buys', icon: Trophy },
          { id: 'unsold', label: `Unsold (${unsoldPlayers.length})`, icon: Ban },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold transition whitespace-nowrap ${
                tab === t.id
                  ? 'bg-[#0B0F19] text-white'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'squads' && (
        <div className="grid md:grid-cols-2 gap-5">
          {teamSquads.map(({ team, players, totalSpent }) => (
            <div key={team._id} className="bg-card-surface overflow-hidden">
              <div
                className="px-5 py-4 text-white flex items-center justify-between"
                style={{
                  background: `linear-gradient(135deg, ${team.color || '#0f172a'} 0%, #0B0F19 130%)`,
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    src={team.logo}
                    name={team.shortName}
                    size="sm"
                    color="rgba(0,0,0,0.25)"
                  />
                  <div className="min-w-0">
                    <h3 className="font-extrabold truncate">{team.name}</h3>
                    <p className="text-xs text-white/80">
                      {players.length} players • Spent {formatMoney(totalSpent)}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wider text-white/75 font-bold">
                    Remaining
                  </p>
                  <p className="font-mono font-extrabold tabular-nums">
                    {formatMoney(team.remainingPurse)}
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {players.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-8">No players bought yet</p>
                ) : (
                  players.map((p) => (
                    <div
                      key={p._id}
                      className="px-5 py-3 flex items-center justify-between gap-2 text-sm hover:bg-slate-50 transition"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{p.name}</p>
                        <p className="text-xs text-slate-500">
                          {p.role} • Cat {p.category}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono font-extrabold text-emerald-700 tabular-nums">
                          {formatMoney(p.soldPrice)}
                        </span>
                        <button
                          onClick={() => setBidPlayerId(p._id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-amber-50 hover:text-amber-600 transition"
                          title="View bid history"
                        >
                          <History className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'leaderboard' && (
        <div className="bg-card-surface overflow-hidden">
          {leaderboard.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-12">No players sold yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3 text-left">Rank</th>
                    <th className="px-4 py-3 text-left">Player</th>
                    <th className="px-4 py-3 text-left">Role</th>
                    <th className="px-4 py-3 text-left">Team</th>
                    <th className="px-4 py-3 text-right">Sold Price</th>
                    <th className="px-5 py-3 text-right">Audit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leaderboard.map((p, idx) => (
                    <tr key={p._id} className="hover:bg-slate-50/80 transition">
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-lg font-mono text-xs font-extrabold ${
                            idx === 0
                              ? 'bg-amber-400 text-slate-950'
                              : idx === 1
                              ? 'bg-slate-200 text-slate-800'
                              : idx === 2
                              ? 'bg-orange-100 text-orange-800'
                              : 'text-slate-500'
                          }`}
                        >
                          {idx + 1}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <Avatar src={p.photo} name={p.name} size="sm" />
                          <div>
                            <p className="font-bold text-slate-900">{p.name}</p>
                            <p className="text-xs text-slate-500">Cat {p.category}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                            ROLE_BADGE_CLASSES[p.role] || ''
                          }`}
                        >
                          {p.role}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-800">
                        {p.soldToTeamId?.name || '—'}
                      </td>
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
      )}

      {tab === 'unsold' && (
        <div className="bg-card-surface overflow-hidden">
          {unsoldPlayers.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-12">No unsold players.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {unsoldPlayers.map((p) => (
                <div
                  key={p._id}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-3">
                    <Avatar src={p.photo} name={p.name} size="sm" />
                    <div>
                      <p className="font-bold text-slate-900">{p.name}</p>
                      <p className="text-xs text-slate-500">
                        {p.role} • {p.area} • Cat {p.category}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase font-bold text-slate-400">Base Price</p>
                    <p className="font-mono font-extrabold text-slate-800 tabular-nums">
                      {formatMoney(p.basePrice)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <BidHistoryModal playerId={bidPlayerId} onClose={() => setBidPlayerId(null)} />
    </div>
  );
}
