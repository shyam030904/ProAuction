import { useCallback, useEffect, useState } from 'react';
import { Bookmark, Shield, TrendingUp, Save, Sparkles } from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { useToast } from '../context/ToastContext';
import { formatMoney } from '../utils/format';

export default function TeamStrategyDrawer({ tournamentId, currentPlayer, tournament }) {
  const toast = useToast();
  const [strategy, setStrategy] = useState(null);
  const [shortlisted, setShortlisted] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [ceiling, setCeiling] = useState('');
  const [saving, setSaving] = useState(false);

  const loadStrategy = useCallback(async () => {
    if (!tournamentId) return;
    try {
      const { data } = await api.get(`/strategy/${tournamentId}`);
      setStrategy(data);
    } catch {
      // ignore if user is not a captain
    }
  }, [tournamentId]);

  useEffect(() => {
    loadStrategy();
  }, [loadStrategy, currentPlayer?.id]);

  useEffect(() => {
    if (!strategy || !currentPlayer) {
      setShortlisted(false);
      setNoteText('');
      setCeiling('');
      return;
    }
    const existing = (strategy.notes || []).find(
      (n) => String(n.player_id) === String(currentPlayer.id || currentPlayer._id)
    );
    setShortlisted(Boolean(existing?.is_shortlisted));
    setNoteText(existing?.notes || '');
    setCeiling(existing?.max_ceiling != null ? String(existing.max_ceiling) : '');
  }, [strategy, currentPlayer]);

  const handleSaveNote = async () => {
    if (!currentPlayer) return;
    setSaving(true);
    try {
      await api.put(`/strategy/${tournamentId}/note`, {
        playerId: currentPlayer.id || currentPlayer._id,
        isShortlisted: shortlisted,
        notes: noteText,
        maxCeiling: ceiling ? Number(ceiling) : null,
      });
      toast.success('Private strategy saved');
      await loadStrategy();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (!strategy) return null;

  return (
    <div className="bg-[#0B0F19] text-white border border-slate-800 rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-amber-400" />
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
            Private Team Dashboard & Strategy
          </h3>
        </div>
        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-bold">
          Only Visible To You
        </span>
      </div>

      {/* Squad Strength Meter & Key Metrics */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400 font-semibold flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Squad Strength Meter
          </span>
          <span className="font-mono font-extrabold text-emerald-400">
            {strategy.squadStrength}%
          </span>
        </div>
        <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all"
            style={{ width: `${strategy.squadStrength}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5">
          <p className="text-slate-400 text-[10px] uppercase">Slots Left</p>
          <p className="font-mono font-extrabold text-base mt-0.5">{strategy.slotsRemaining}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5">
          <p className="text-slate-400 text-[10px] uppercase">Suggested Ceiling</p>
          <p className="font-mono font-extrabold text-base text-amber-400 mt-0.5">
            {formatMoney(strategy.suggestedCeiling)}
          </p>
        </div>
        {tournament?.overseasLimitEnabled && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5">
            <p className="text-slate-400 text-[10px] uppercase">Overseas</p>
            <p className="font-mono font-extrabold text-base mt-0.5">
              {strategy.overseasCount}/{tournament.maxOverseasPerTeam}
            </p>
          </div>
        )}
      </div>

      {/* Role Gaps & Budget by Role */}
      {strategy.roleGaps?.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs space-y-1">
          <p className="font-bold text-amber-300 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5" /> Role Gaps
          </p>
          <div className="flex flex-wrap gap-2">
            {strategy.roleGaps.map((g) => (
              <span
                key={g.role}
                className="px-2 py-0.5 rounded-lg bg-slate-900 text-amber-200 border border-amber-500/30"
              >
                {g.role}: need {g.needed} more
              </span>
            ))}
          </div>
        </div>
      )}

      {Object.keys(strategy.budgetByRole || {}).length > 0 && (
        <div className="text-xs space-y-1.5">
          <p className="text-slate-400 font-semibold">Budget Allocation by Role</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(strategy.budgetByRole).map(([role, amt]) => (
              <span
                key={role}
                className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-200"
              >
                {role}: <strong className="text-amber-400 font-mono">{formatMoney(amt)}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Private Notes & Shortlist for Current Player */}
      {currentPlayer && (
        <div className="pt-3 border-t border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-200">
              Notes for {currentPlayer.name}
            </span>
            <button
              type="button"
              onClick={() => setShortlisted((s) => !s)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                shortlisted
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-slate-900 text-slate-300 border-slate-700'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              {shortlisted ? 'Shortlisted' : 'Shortlist'}
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Private note (e.g. target up to 15k)..."
              className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <input
              type="number"
              value={ceiling}
              onChange={(e) => setCeiling(e.target.value)}
              placeholder="Max ₹"
              className="w-24 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              onClick={handleSaveNote}
              disabled={saving}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
