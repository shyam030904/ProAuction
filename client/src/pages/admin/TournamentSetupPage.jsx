import { useEffect, useState } from 'react';
import { Settings, Plus, Save, Upload, AlertTriangle } from 'lucide-react';
import api, { getErrorMessage } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import Spinner from '../../components/Spinner';

const SPORTS = ['Cricket', 'Football', 'Kabaddi', 'Volleyball', 'Other'];

const FIXED_BASE_PRICE_CATEGORIES = [{ code: 'A', label: 'Standard', price: 2000 }];
const FIXED_INCREMENT_SLABS = [
  { upTo: 30000, increment: 2000 },
  { upTo: null, increment: 5000 },
];

const DEFAULT_FORM = {
  name: '',
  sport: 'Cricket',
  totalPlayers: 40,
  totalTeams: 4,
  playersPerTeam: 10,
  teamPurse: 100000,
  bidTimerSeconds: 20,
  defaultBasePrice: 2000,
  stepUnder30k: 1000,
  stepAbove30k: 5000,
  overseasLimitEnabled: false,
  maxOverseasPerTeam: 4,
  roleRequirementsEnabled: false,
  minBatsmen: 0,
  minBowlers: 0,
  minAllRounders: 0,
  minWicketkeepers: 0,
  autoBidEnabled: false,
  bidExtensionWindowSec: 0,
  bidExtensionAddSec: 0,
  date: '',
  venue: '',
};

export default function TournamentSetupPage({ onSaved }) {
  const toast = useToast();
  const [tournamentId, setTournamentId] = useState(null);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [logoFile, setLogoFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get('/tournaments/active')
      .then((res) => {
        const t = res.data.tournament;
        if (t) {
          setTournamentId(t._id);
          setForm({
            name: t.name || '',
            sport: SPORTS.includes(t.sport) ? t.sport : 'Other',
            totalPlayers: t.totalPlayers ?? 40,
            totalTeams: t.totalTeams ?? 4,
            playersPerTeam: t.maxSquadSize || t.minSquadSize || 10,
            teamPurse: t.teamPurse ?? 100000,
            bidTimerSeconds: t.bidTimerSeconds ?? 20,
            defaultBasePrice: t.defaultBasePrice ?? 2000,
            stepUnder30k: t.incrementSlabs?.[0]?.increment ?? 1000,
            stepAbove30k: t.incrementSlabs?.[1]?.increment ?? 5000,
            overseasLimitEnabled: Boolean(t.overseasLimitEnabled),
            maxOverseasPerTeam: t.maxOverseasPerTeam ?? 4,
            roleRequirementsEnabled: Boolean(t.roleRequirementsEnabled),
            minBatsmen: t.roleRequirements?.Batsman ?? 0,
            minBowlers: t.roleRequirements?.Bowler ?? 0,
            minAllRounders: t.roleRequirements?.['All-rounder'] ?? 0,
            minWicketkeepers: t.roleRequirements?.Wicketkeeper ?? 0,
            autoBidEnabled: Boolean(t.autoBidEnabled),
            bidExtensionWindowSec: t.bidExtensionWindowSec ?? 0,
            bidExtensionAddSec: t.bidExtensionAddSec ?? 0,
            date: t.date ? new Date(t.date).toISOString().slice(0, 10) : '',
            venue: t.venue && t.venue !== 'TBD' ? t.venue : '',
          });
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e, asNew = false) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('name', form.name.trim());
      fd.append('sport', form.sport);
      fd.append('totalPlayers', Number(form.totalPlayers));
      fd.append('totalTeams', Number(form.totalTeams));
      fd.append('minSquadSize', Number(form.playersPerTeam));
      fd.append('maxSquadSize', Number(form.playersPerTeam));
      fd.append('teamPurse', Number(form.teamPurse));
      fd.append('bidTimerSeconds', Number(form.bidTimerSeconds));
      if (form.date) fd.append('date', form.date);
      if (form.venue.trim()) fd.append('venue', form.venue.trim());
      fd.append('isActive', 'true');
      fd.append(
        'basePriceCategories',
        JSON.stringify([{ code: 'A', label: 'Standard', price: Number(form.defaultBasePrice || 2000) }])
      );
      fd.append(
        'incrementSlabs',
        JSON.stringify([
          { upTo: 30000, increment: Number(form.stepUnder30k || 1000) },
          { upTo: null, increment: Number(form.stepAbove30k || 5000) },
        ])
      );
      fd.append('defaultBasePrice', Number(form.defaultBasePrice || 2000));
      fd.append('overseasLimitEnabled', String(Boolean(form.overseasLimitEnabled)));
      fd.append('maxOverseasPerTeam', Number(form.maxOverseasPerTeam || 4));
      fd.append('roleRequirementsEnabled', String(Boolean(form.roleRequirementsEnabled)));
      fd.append(
        'roleRequirements',
        JSON.stringify({
          Batsman: Number(form.minBatsmen || 0),
          Bowler: Number(form.minBowlers || 0),
          'All-rounder': Number(form.minAllRounders || 0),
          Wicketkeeper: Number(form.minWicketkeepers || 0),
        })
      );
      fd.append('autoBidEnabled', String(Boolean(form.autoBidEnabled)));
      fd.append('bidExtensionWindowSec', Number(form.bidExtensionWindowSec || 0));
      fd.append('bidExtensionAddSec', Number(form.bidExtensionAddSec || 0));
      if (logoFile) fd.append('logo', logoFile);

      let savedTournament;
      if (tournamentId && !asNew) {
        const { data } = await api.put(`/tournaments/${tournamentId}`, fd);
        savedTournament = data.tournament;
        setTournamentId(savedTournament._id);
        toast.success('Tournament settings updated!');
      } else {
        const { data } = await api.post('/tournaments', fd);
        savedTournament = data.tournament;
        setTournamentId(savedTournament._id);
        toast.success('New tournament created and set active!');
      }
      setLogoFile(null);
      if (onSaved) onSaved(savedTournament);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Spinner label="Loading tournament settings..." />;

  const neededPlayers = Number(form.totalTeams || 0) * Number(form.playersPerTeam || 0);
  const hasPlayerShortfall =
    Number(form.totalPlayers || 0) > 0 && neededPlayers > 0 && Number(form.totalPlayers) < neededPlayers;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#0B1220] text-[#F5B301] flex items-center justify-center">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Tournament Setup</h1>
          <p className="text-sm text-slate-500">
            Configure tournament details, team limits, purse, and bid timer
          </p>
        </div>
      </div>

      <form onSubmit={(e) => handleSave(e, false)} className="space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            {/* 1. Tournament Name */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Tournament Name *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Premier League 2026"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* 2. Sport */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Sport *</label>
              <select
                value={form.sport}
                onChange={(e) => setForm({ ...form, sport: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white outline-none focus:ring-2 focus:ring-amber-500"
              >
                {SPORTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Total number of players */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Total number of players *
              </label>
              <input
                type="number"
                required
                min={1}
                value={form.totalPlayers}
                onChange={(e) => setForm({ ...form, totalPlayers: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* 4. Total number of captains */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Total number of captains *
              </label>
              <input
                type="number"
                required
                min={1}
                value={form.totalTeams}
                onChange={(e) => setForm({ ...form, totalTeams: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* 5. Players per team */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Players per team *
              </label>
              <input
                type="number"
                required
                min={1}
                value={form.playersPerTeam}
                onChange={(e) => setForm({ ...form, playersPerTeam: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* 6. Purse per captain */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Purse per captain *
              </label>
              <input
                type="number"
                required
                min={1}
                value={form.teamPurse}
                onChange={(e) => setForm({ ...form, teamPurse: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* 7. Bid Timer (sec) */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Bid Timer (sec) *
              </label>
              <input
                type="number"
                required
                min={5}
                max={300}
                value={form.bidTimerSeconds}
                onChange={(e) => setForm({ ...form, bidTimerSeconds: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* 8. Date (optional) */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Date (Optional)
              </label>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* 8. Venue (optional) */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Venue (Optional)
              </label>
              <input
                type="text"
                value={form.venue}
                onChange={(e) => setForm({ ...form, venue: e.target.value })}
                placeholder="e.g. City Stadium"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* 8. Tournament Logo (optional) */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Tournament Logo (Optional)
              </label>
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer hover:bg-slate-50 w-full">
                <Upload className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {logoFile ? logoFile.name : 'Upload Tournament Logo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {hasPlayerShortfall && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Warning: Total players ({form.totalPlayers}) is less than captains × players per
                team ({neededPlayers}). There will not be enough players to fill all teams.
              </span>
            </div>
          )}
        </div>

        {/* Configurable Auction Rules (Optional / Per-Tournament) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <h2 className="text-base font-extrabold text-slate-900">
            Bidding & Squad Rules (Configurable)
          </h2>
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Default Base Price (₹)
              </label>
              <input
                type="number"
                min={500}
                step={500}
                value={form.defaultBasePrice}
                onChange={(e) => setForm({ ...form, defaultBasePrice: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Step up to ₹30,000
              </label>
              <input
                type="number"
                min={500}
                step={500}
                value={form.stepUnder30k}
                onChange={(e) => setForm({ ...form, stepUnder30k: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Step after ₹30,000
              </label>
              <input
                type="number"
                min={1000}
                step={500}
                value={form.stepAbove30k}
                onChange={(e) => setForm({ ...form, stepAbove30k: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <label className="flex items-center gap-2.5 text-sm font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={form.autoBidEnabled}
                onChange={(e) => setForm({ ...form, autoBidEnabled: e.target.checked })}
                className="w-4 h-4 accent-amber-500"
              />
              Enable Server Auto-Bid (with max limit)
            </label>

            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-700">Last-Sec Extension:</span>
              <input
                type="number"
                min={0}
                max={30}
                value={form.bidExtensionWindowSec}
                onChange={(e) => setForm({ ...form, bidExtensionWindowSec: e.target.value })}
                className="w-16 px-2 py-1 rounded-lg border border-slate-300"
                title="Window seconds"
              />
              <span>s → +</span>
              <input
                type="number"
                min={0}
                max={60}
                value={form.bidExtensionAddSec}
                onChange={(e) => setForm({ ...form, bidExtensionAddSec: e.target.value })}
                className="w-16 px-2 py-1 rounded-lg border border-slate-300"
                title="Extension seconds"
              />
              <span>s</span>
            </div>

            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.overseasLimitEnabled}
                  onChange={(e) => setForm({ ...form, overseasLimitEnabled: e.target.checked })}
                  className="w-4 h-4 accent-amber-500"
                />
                Overseas Limit
              </label>
              {form.overseasLimitEnabled && (
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={form.maxOverseasPerTeam}
                  onChange={(e) => setForm({ ...form, maxOverseasPerTeam: e.target.value })}
                  className="w-20 px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
                />
              )}
            </div>

            <label className="flex items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={form.roleRequirementsEnabled}
                onChange={(e) => setForm({ ...form, roleRequirementsEnabled: e.target.checked })}
                className="w-4 h-4 accent-amber-500"
              />
              Enforce Min Role Requirements
            </label>
          </div>

          {form.roleRequirementsEnabled && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              {[
                ['minBatsmen', 'Min Batsmen'],
                ['minBowlers', 'Min Bowlers'],
                ['minAllRounders', 'Min All-rounders'],
                ['minWicketkeepers', 'Min Keepers'],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {label}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={form[key]}
                    onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {tournamentId && (
            <button
              type="button"
              disabled={saving}
              onClick={(e) => handleSave(e, true)}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold text-sm"
            >
              <Plus className="w-4 h-4" /> Save as New Tournament
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#F5B301] hover:brightness-95 text-[#0B1220] font-extrabold text-sm shadow-sm disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : tournamentId ? 'Save Changes' : 'Create Tournament'}
          </button>
        </div>
      </form>
    </div>
  );
}
