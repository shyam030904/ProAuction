import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Gavel, Trophy, Users, UserPlus, Wallet } from 'lucide-react';
import api, { getErrorMessage } from '../../api/client';
import { useToast } from '../../context/ToastContext';

const PURSE_OPTIONS = [
  { value: 1000, label: '1,000 Points' },
  { value: 10000, label: '10,000 Points' },
  { value: 100000, label: '1,00,000 Points (1 Lakh)' },
  { value: 1000000, label: '10,00,000 Points (10 Lakh)' },
];

export default function CreateAuctionStagePage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [name, setName] = useState('');
  const [totalTeams, setTotalTeams] = useState('');
  const [totalPlayers, setTotalPlayers] = useState('');
  const [teamPurse, setTeamPurse] = useState(100000);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/tournaments', {
        name: name.trim(),
        totalTeams: Number(totalTeams),
        totalPlayers: Number(totalPlayers),
        teamPurse: Number(teamPurse),
        isActive: true,
      });
      toast.success('Auction stage created!');
      navigate('/auction', { replace: true });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to create auction stage'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = () => {
    navigate('/auction', { replace: true });
  };

  return (
    <div className="max-w-lg mx-auto py-8">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8">
        <div className="text-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center mx-auto mb-3">
            <Gavel className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">Create Auction Stage</h1>
          <p className="text-sm text-slate-500 mt-1">
            Enter tournament details to set up your auction stage
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="tournament-name"
              className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 mb-1"
            >
              <Trophy className="w-4 h-4 text-amber-500" />
              Tournament Name
            </label>
            <input
              id="tournament-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Premier Cricket League 2026"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none text-sm"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="no-of-teams"
                className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 mb-1"
              >
                <Users className="w-4 h-4 text-amber-500" />
                No. of Teams
              </label>
              <input
                id="no-of-teams"
                type="number"
                required
                min={2}
                value={totalTeams}
                onChange={(e) => setTotalTeams(e.target.value)}
                placeholder="e.g. 8"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="total-players"
                className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 mb-1"
              >
                <UserPlus className="w-4 h-4 text-amber-500" />
                Total Number of Players
              </label>
              <input
                id="total-players"
                type="number"
                required
                min={1}
                value={totalPlayers}
                onChange={(e) => setTotalPlayers(e.target.value)}
                placeholder="e.g. 80"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none text-sm"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="team-purse"
              className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 mb-1"
            >
              <Wallet className="w-4 h-4 text-amber-500" />
              Purse (Points)
            </label>
            <select
              id="team-purse"
              value={teamPurse}
              onChange={(e) => setTeamPurse(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none text-sm"
            >
              {PURSE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="pt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={handleCancel}
              disabled={submitting}
              className="flex-1 py-3 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-sm transition disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm transition disabled:opacity-60"
            >
              {submitting ? 'Creating...' : 'Create Auction Stage'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
