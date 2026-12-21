import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, X, Link2 } from 'lucide-react';
import api, { getErrorMessage } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { formatMoney } from '../../utils/format';
import { getRolesForSport } from '../../utils/roles';
import Avatar from '../../components/Avatar';
import Spinner from '../../components/Spinner';
import InviteLinkModal from '../../components/InviteLinkModal';
import CaptainRegLinkModal from '../../components/CaptainRegLinkModal';

const EMPTY_TEAM = {
  name: '',
  shortName: '',
  color: '#0ea5e9',
  ownerName: '',
  captainRole: '',
  totalPurse: '',
};

export default function AdminTeamsPage({ onChanged }) {
  const toast = useToast();
  const [teams, setTeams] = useState([]);
  const [tournament, setTournament] = useState(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_TEAM);
  const [logoFile, setLogoFile] = useState(null);
  const [captainPhotoFile, setCaptainPhotoFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [inviteTeam, setInviteTeam] = useState(null);
  const [regLinkOpen, setRegLinkOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/teams');
      setTeams(data.teams);
      setTournament(data.tournament);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...EMPTY_TEAM, totalPurse: tournament?.teamPurse || 25000 });
    setLogoFile(null);
    setCaptainPhotoFile(null);
    setModalOpen(true);
  };

  const openEdit = (team) => {
    const allowedRoles = getRolesForSport(tournament?.sport);
    const validRole = allowedRoles.includes(team.captainRole) ? team.captainRole : '';
    setEditingId(team._id);
    setForm({
      name: team.name,
      shortName: team.shortName || '',
      color: team.color || '#0ea5e9',
      ownerName: team.ownerName || '',
      captainRole: validRole,
      totalPurse: team.totalPurse,
    });
    setLogoFile(null);
    setCaptainPhotoFile(null);
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (v === '' || v == null) return;
        fd.append(k, v);
      });
      if (logoFile) fd.append('logo', logoFile);
      if (captainPhotoFile) fd.append('captainPhoto', captainPhotoFile);

      if (editingId) {
        await api.put(`/teams/${editingId}`, fd);
        toast.success('Team updated');
      } else {
        await api.post('/teams', fd);
        toast.success('Team created');
      }
      setModalOpen(false);
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (team) => {
    if (!window.confirm(`Delete team "${team.name}"?`)) return;
    try {
      await api.delete(`/teams/${team._id}`);
      toast.success('Team deleted');
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  if (loading) return <Spinner label="Loading teams..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Manage Teams</h1>
          <p className="text-sm text-slate-500">
            Create teams and auto-generate Owner login credentials
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {tournament && (
            <button
              onClick={() => setRegLinkOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B1220] hover:bg-slate-800 text-white font-bold text-sm"
            >
              <Link2 className="w-4 h-4 text-[#F5B301]" /> Captain registration link
            </button>
          )}
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm"
          >
            <Plus className="w-4 h-4" /> Add Team
          </button>
        </div>
      </div>

      {/* Mobile / Tablet Card View */}
      <div className="grid sm:grid-cols-2 gap-4 md:hidden">
        {teams.length === 0 ? (
          <div className="bg-card-surface p-8 text-center text-sm text-slate-400 col-span-full">
            No teams created yet.
          </div>
        ) : (
          teams.map((t) => (
            <div key={t._id} className="bg-card-surface overflow-hidden">
              <div className="h-1.5 w-full" style={{ backgroundColor: t.color || '#0f172a' }} />
              <div className="p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <Avatar src={t.logo} name={t.shortName} size="sm" color={t.color || '#0f172a'} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-900 truncate">{t.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      {t.captainPhoto && (
                        <img
                          src={t.captainPhoto}
                          alt={t.ownerName}
                          className="w-5 h-5 rounded-full object-cover border border-slate-200"
                        />
                      )}
                      <p className="text-xs text-slate-500 truncate">
                        {t.ownerName || '—'}
                        {t.captainRole ? ` • ${t.captainRole}` : ''}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                  <span className="font-mono font-bold text-emerald-700">
                    {formatMoney(t.remainingPurse)} / {formatMoney(t.totalPurse)}
                  </span>
                  <span className="font-semibold text-slate-600">{t.playersBought} bought</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setInviteTeam(t)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold"
                  >
                    <Link2 className="w-3.5 h-3.5" /> Invite captain
                  </button>
                  <button
                    onClick={() => openEdit(t)}
                    className="p-2.5 rounded-xl bg-slate-100 text-slate-700"
                    title="Edit"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(t)}
                    className="p-2.5 rounded-xl bg-rose-50 text-rose-600"
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table View */}
      <div className="hidden md:block bg-card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="text-left px-5 py-3">Team</th>
                <th className="text-left px-4 py-3">Captain / Owner</th>
                <th className="text-left px-4 py-3">Role</th>
                <th className="text-left px-4 py-3">Login Email</th>
                <th className="text-right px-4 py-3">Purse Left / Total</th>
                <th className="text-center px-4 py-3">Bought</th>
                <th className="text-right px-5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {teams.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-slate-400">
                    No teams created yet.
                  </td>
                </tr>
              ) : (
                teams.map((t) => (
                  <tr key={t._id} className="hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar
                          src={t.logo}
                          name={t.shortName}
                          size="sm"
                          color={t.color || '#0f172a'}
                        />
                        <div>
                          <p className="font-bold text-slate-900">{t.name}</p>
                          <p className="text-xs text-slate-500">{t.shortName}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      <div className="flex items-center gap-2.5">
                        {t.captainPhoto && (
                          <img
                            src={t.captainPhoto}
                            alt={t.ownerName}
                            className="w-7 h-7 rounded-full object-cover border border-slate-200 shrink-0"
                          />
                        )}
                        <span>{t.ownerName || '—'}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{t.captainRole || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{t.ownerEmail || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span className="font-bold text-emerald-700">
                        {formatMoney(t.remainingPurse)}
                      </span>
                      <span className="text-slate-400"> / {formatMoney(t.totalPurse)}</span>
                    </td>
                    <td className="px-4 py-3 text-center font-semibold">{t.playersBought}</td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => setInviteTeam(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold mr-1"
                          title="Invite captain by email"
                        >
                          <Link2 className="w-3.5 h-3.5" /> Invite captain
                        </button>
                        <button
                          onClick={() => openEdit(t)}
                          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
                          title="Edit"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(t)}
                          className="p-2 rounded-lg text-rose-600 hover:bg-rose-50"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <InviteLinkModal team={inviteTeam} onClose={() => setInviteTeam(null)} />
      <CaptainRegLinkModal
        tournament={tournament}
        open={regLinkOpen}
        onClose={() => setRegLinkOpen(false)}
        onUpdated={(upd) => setTournament(upd)}
      />

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="font-bold text-slate-900">
                {editingId ? 'Edit Team' : 'Create New Team'}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Team Name *
                  </label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Short Code (optional)
                  </label>
                  <input
                    maxLength={6}
                    value={form.shortName}
                    onChange={(e) =>
                      setForm({ ...form, shortName: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm uppercase font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Total Purse *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={form.totalPurse}
                    onChange={(e) => setForm({ ...form, totalPurse: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Brand Color
                  </label>
                  <input
                    type="color"
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    className="w-full h-10 rounded-xl border border-slate-300 p-1 cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Captain Name *
                  </label>
                  <input
                    required
                    value={form.ownerName}
                    onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Captain Role *
                  </label>
                  <select
                    required
                    value={form.captainRole}
                    onChange={(e) => setForm({ ...form, captainRole: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="" disabled>
                      Select role
                    </option>
                    {getRolesForSport(tournament?.sport).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Captain Photo (optional)
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setCaptainPhotoFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Team Logo (optional)
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-600"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Team'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
