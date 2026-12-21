import { useEffect, useState } from 'react';
import {
  Search,
  Check,
  XCircle,
  Pencil,
  Trash2,
  X,
  Link2,
  Plus,
} from 'lucide-react';
import api, { getErrorMessage } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { formatMoney, ROLE_BADGE_CLASSES, STATUS_BADGE_CLASSES } from '../../utils/format';
import { getRolesForSport } from '../../utils/roles';
import Avatar from '../../components/Avatar';
import Spinner from '../../components/Spinner';
import PlayerRegLinkModal from '../../components/PlayerRegLinkModal';

const STATUSES = ['registered', 'approved', 'in-auction', 'sold', 'unsold'];

export default function AdminPlayersPage({ onChanged }) {
  const toast = useToast();
  const [players, setPlayers] = useState([]);
  const [tournament, setTournament] = useState(null);
  const [regLinkOpen, setRegLinkOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({ name: '', age: '', role: '', area: '', phone: '' });
  const [addPhoto, setAddPhoto] = useState(null);
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/players', {
        params: {
          search: search || undefined,
          role: roleFilter || undefined,
          category: catFilter || undefined,
          status: statusFilter || undefined,
        },
      });
      setPlayers(data.players);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api
      .get('/tournaments/active')
      .then((res) => {
        setTournament(res.data.tournament);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [search, roleFilter, catFilter, statusFilter]);

  const ROLES = getRolesForSport(tournament?.sport || 'Cricket');

  const changeStatus = async (player, status) => {
    try {
      await api.patch(`/players/${player._id}/status`, { status });
      toast.success(`${player.name} marked as ${status}`);
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleDelete = async (player) => {
    if (!window.confirm(`Delete player "${player.name}"?`)) return;
    try {
      await api.delete(`/players/${player._id}`);
      toast.success('Player deleted');
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleAddPlayer = async (e) => {
    e.preventDefault();
    if (!addPhoto) {
      toast.error('Player photo is required');
      return;
    }
    setAdding(true);
    try {
      const catCode = tournament?.basePriceCategories?.[0]?.code || 'A';
      const fd = new FormData();
      fd.append('name', addForm.name.trim());
      fd.append('age', Number(addForm.age));
      fd.append('role', addForm.role);
      fd.append('area', addForm.area.trim() || 'Local');
      fd.append('phone', addForm.phone.trim() || String(Date.now()).slice(-10));
      fd.append('category', catCode);
      fd.append('basePrice', 2000);
      fd.append('photo', addPhoto);
      await api.post('/players/register', fd);
      toast.success('Player added');
      setAddOpen(false);
      setAddPhoto(null);
      setAddForm({ name: '', age: '', role: '', area: '', phone: '' });
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setAdding(false);
    }
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put(`/players/${editing._id}`, {
        name: editing.name,
        role: editing.role,
        age: Number(editing.age),
        area: editing.area,
        phone: editing.phone,
        category: editing.category,
        basePrice: Number(editing.basePrice),
        status: editing.status,
      });
      toast.success('Player updated');
      setEditing(null);
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Manage Players</h1>
          <p className="text-sm text-slate-500">
            Approve registrations, edit details, or filter the player pool
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {tournament && (
            <button
              onClick={() => setRegLinkOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B1220] hover:bg-slate-800 text-white font-bold text-sm"
            >
              <Link2 className="w-4 h-4 text-[#F5B301]" /> Player registration link
            </button>
          )}
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm"
          >
            <Plus className="w-4 h-4" /> Add Player
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 shadow-sm">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search name, area, phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
        >
          <option value="">All Roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
        >
          <option value="">All Categories</option>
          <option value="A">Category A</option>
          <option value="B">Category B</option>
          <option value="C">Category C</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        {loading ? (
          <Spinner label="Loading players..." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="text-left px-5 py-3">Player</th>
                  <th className="text-left px-4 py-3">Role</th>
                  <th className="text-left px-4 py-3">Area / Phone</th>
                  <th className="text-center px-3 py-3">Cat</th>
                  <th className="text-right px-4 py-3">Base</th>
                  <th className="text-center px-4 py-3">Status</th>
                  <th className="text-right px-5 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {players.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-10 text-slate-400">
                      No matching players found.
                    </td>
                  </tr>
                ) : (
                  players.map((p) => (
                    <tr key={p._id} className="hover:bg-slate-50">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar src={p.photo} name={p.name} size="sm" />
                          <div>
                            <p className="font-bold text-slate-900">{p.name}</p>
                            <p className="text-xs text-slate-500">Age {p.age}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium border ${
                            ROLE_BADGE_CLASSES[p.role] || ''
                          }`}
                        >
                          {p.role}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <p className="font-medium text-slate-800">{p.area}</p>
                        <p>{p.phone}</p>
                      </td>
                      <td className="px-3 py-3 text-center font-bold">{p.category}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatMoney(p.basePrice)}
                        {p.soldPrice != null && (
                          <p className="text-xs text-emerald-700 font-bold">
                            Sold {formatMoney(p.soldPrice)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border capitalize ${
                            STATUS_BADGE_CLASSES[p.status] || ''
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {p.status === 'registered' && (
                            <button
                              onClick={() => changeStatus(p, 'approved')}
                              className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              title="Approve"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          )}
                          {(p.status === 'approved' || p.status === 'registered') && (
                            <button
                              onClick={() => changeStatus(p, 'unsold')}
                              className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100"
                              title="Reject / Mark Unsold"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() =>
                              setEditing({
                                ...p,
                                role: ROLES.includes(p.role) ? p.role : '',
                              })
                            }
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                            title="Edit"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          {p.status !== 'sold' && (
                            <button
                              onClick={() => handleDelete(p)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      <PlayerRegLinkModal
        tournament={tournament}
        open={regLinkOpen}
        onClose={() => setRegLinkOpen(false)}
        onUpdated={(upd) => setTournament(upd)}
      />

      {addOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="font-bold text-slate-900">Add Player</h3>
              <button onClick={() => setAddOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddPlayer} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Name *</label>
                <input
                  required
                  minLength={2}
                  value={addForm.name}
                  onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Age *</label>
                  <input
                    type="number"
                    required
                    min={10}
                    max={70}
                    value={addForm.age}
                    onChange={(e) => setAddForm({ ...addForm, age: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Role *</label>
                  <select
                    required
                    value={addForm.role}
                    onChange={(e) => setAddForm({ ...addForm, role: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="" disabled>
                      Select role
                    </option>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Phone *</label>
                  <input
                    required
                    minLength={7}
                    value={addForm.phone}
                    onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Area *</label>
                  <input
                    required
                    minLength={2}
                    value={addForm.area}
                    onChange={(e) => setAddForm({ ...addForm, area: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Player Photo *</label>
                <input
                  type="file"
                  required
                  accept="image/*"
                  onChange={(e) => setAddPhoto(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adding}
                  className="px-5 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm disabled:opacity-60"
                >
                  {adding ? 'Adding...' : 'Add Player'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="font-bold text-slate-900">Edit Player</h3>
              <button onClick={() => setEditing(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={saveEdit} className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Name</label>
                  <input
                    required
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Role *</label>
                  <select
                    required
                    value={editing.role}
                    onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="" disabled>
                      Select role
                    </option>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Age</label>
                  <input
                    type="number"
                    required
                    value={editing.age}
                    onChange={(e) => setEditing({ ...editing, age: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Phone</label>
                  <input
                    required
                    value={editing.phone}
                    onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Area</label>
                  <input
                    required
                    value={editing.area}
                    onChange={(e) => setEditing({ ...editing, area: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Category</label>
                  <input
                    required
                    value={editing.category}
                    onChange={(e) =>
                      setEditing({ ...editing, category: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Base Price</label>
                  <input
                    type="number"
                    required
                    value={editing.basePrice}
                    onChange={(e) => setEditing({ ...editing, basePrice: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Status</label>
                  <select
                    value={editing.status}
                    onChange={(e) => setEditing({ ...editing, status: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
