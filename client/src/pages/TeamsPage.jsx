import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, Wallet, ArrowRight } from 'lucide-react';
import api from '../api/client';
import { formatMoney } from '../utils/format';
import Avatar from '../components/Avatar';
import Spinner from '../components/Spinner';

export default function TeamsPage() {
  const [teams, setTeams] = useState([]);
  const [tournament, setTournament] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/teams')
      .then((res) => {
        setTeams(res.data.teams);
        setTournament(res.data.tournament);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Spinner label="Loading teams..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-amber-600">
            Franchises
          </p>
          <h1 className="text-3xl font-extrabold text-slate-900 mt-0.5">Teams</h1>
          <p className="text-sm text-slate-500 mt-1">
            {tournament?.name} • Squad size {tournament?.minSquadSize}–{tournament?.maxSquadSize} players
          </p>
        </div>
      </div>

      {teams.length === 0 ? (
        <div className="bg-card-surface p-12 text-center text-slate-500">
          No teams added yet.
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {teams.map((team) => {
            const spent = team.totalPurse - team.remainingPurse;
            const pct = team.totalPurse
              ? Math.round((team.remainingPurse / team.totalPurse) * 100)
              : 0;
            return (
              <Link
                key={team._id}
                to={`/team/${team._id}`}
                className="group bg-card-surface overflow-hidden hover:shadow-elevated hover:-translate-y-0.5 transition-all flex flex-col"
              >
                <div
                  className="h-2 w-full"
                  style={{ backgroundColor: team.color || '#0f172a' }}
                />
                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-center gap-3 mb-5">
                    <Avatar
                      src={team.logo}
                      name={team.shortName || team.name}
                      size="md"
                      color={team.color || '#0f172a'}
                    />
                    <div className="min-w-0">
                      <h2 className="font-extrabold text-slate-900 truncate">{team.name}</h2>
                      <p className="text-xs text-slate-500 truncate">Captain: {team.ownerName || '—'}</p>
                    </div>
                  </div>

                  <div className="space-y-2.5 text-sm flex-1">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 flex items-center gap-1.5 text-xs font-medium">
                        <Wallet className="w-3.5 h-3.5" /> Remaining
                      </span>
                      <span className="font-mono font-extrabold text-emerald-700 tabular-nums">
                        {formatMoney(team.remainingPurse)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 text-xs font-medium">Spent</span>
                      <span className="font-mono font-semibold text-slate-700 tabular-nums">
                        {formatMoney(spent)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 flex items-center gap-1.5 text-xs font-medium">
                        <Users className="w-3.5 h-3.5" /> Squad
                      </span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {team.playersBought} / {tournament?.maxSquadSize || '—'}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden pt-0 mt-1">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: team.color || '#0ea5e9' }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-400 text-right font-mono">
                      {pct}% purse left
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-slate-900 group-hover:text-amber-600 transition">
                    <span>View Squad</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
