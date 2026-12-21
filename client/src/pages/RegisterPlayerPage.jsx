import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { UserPlus, CheckCircle2, Upload, AlertTriangle, Lock, Gavel } from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { useToast } from '../context/ToastContext';
import { formatMoney } from '../utils/format';
import { getRolesForSport } from '../utils/roles';
import Spinner from '../components/Spinner';

export default function RegisterPlayerPage() {
  const { token } = useParams();
  const isTokenMode = Boolean(token);
  const toast = useToast();

  const [tournament, setTournament] = useState(null);
  const [tokenInfo, setTokenInfo] = useState(null);
  const [initLoading, setInitLoading] = useState(isTokenMode);
  const [loadError, setLoadError] = useState('');

  const [submitted, setSubmitted] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [form, setForm] = useState({
    name: '',
    role: '',
    age: '',
    area: '',
    phone: '',
    category: 'B',
  });

  useEffect(() => {
    if (isTokenMode) {
      setInitLoading(true);
      setLoadError('');
      api
        .get(`/public/player-register/${token}`)
        .then((res) => {
          setTokenInfo(res.data);
          setForm((f) => ({ ...f, role: '' }));
        })
        .catch((err) => {
          setLoadError(getErrorMessage(err, 'Registration link is invalid or unavailable'));
        })
        .finally(() => setInitLoading(false));
      return;
    }

    api
      .get('/tournaments/active')
      .then((res) => {
        const t = res.data.tournament;
        setTournament(t);
        if (t) {
          setForm((f) => ({
            ...f,
            role: '',
            category: t.basePriceCategories?.[0]?.code || 'B',
          }));
        }
      })
      .catch(() => {});
  }, [isTokenMode, token]);

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoFile(file);
    const reader = new FileReader();
    reader.onload = () => setPhotoPreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleTokenSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');
    if (!photoFile) {
      setSubmitError('Please upload a player photo.');
      return;
    }
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append('name', form.name.trim());
      fd.append('age', form.age);
      fd.append('role', form.role);
      if (photoFile) fd.append('photo', photoFile);

      const { data } = await api.post(`/public/player-register/${token}`, fd);
      setSubmitted(data.player);
    } catch (err) {
      setSubmitError(getErrorMessage(err, 'Registration failed'));
    } finally {
      setLoading(false);
    }
  };

  const handleLegacySubmit = async (e) => {
    e.preventDefault();
    if (!photoFile) {
      toast.error('Please upload a player photo.');
      return;
    }
    setLoading(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      if (photoFile) fd.append('photo', photoFile);

      const { data } = await api.post('/players/register', fd);
      setSubmitted(data.player);
      toast.success('Registration submitted! Waiting for organizer approval.');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Registration failed'));
    } finally {
      setLoading(false);
    }
  };

  if (isTokenMode) {
    if (initLoading) {
      return (
        <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center p-4">
          <Spinner label="Loading registration form..." />
        </div>
      );
    }

    if (loadError) {
      return (
        <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-extrabold text-[#0B1220]">Link Unavailable</h1>
            <p className="text-sm text-slate-600 mt-2">{loadError}</p>
          </div>
        </div>
      );
    }

    const isClosed = !tokenInfo.open;
    const isFull = tokenInfo.slotsLeft <= 0;
    const roles = tokenInfo.roles || getRolesForSport(tokenInfo.sport);

    return (
      <div className="min-h-screen bg-[#F6F7FB] py-6 px-4 sm:py-10">
        <div className="max-w-xl mx-auto space-y-4">
          <div className="bg-[#0B1220] text-white rounded-2xl overflow-hidden shadow-elevated">
            <div className="h-2 bg-[#F5B301]" />
            <div className="p-6 sm:p-7">
              <div className="flex items-center gap-2.5 mb-3">
                <div className="w-8 h-8 rounded-lg bg-[#F5B301] text-[#0B1220] flex items-center justify-center">
                  <Gavel className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-[0.14em] text-[#F5B301]">
                  Player Registration
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                {tokenInfo.tournamentName}
              </h1>
              <p className="text-sm text-slate-300 mt-1">
                {tokenInfo.sport} • {tokenInfo.slotsLeft} player{' '}
                {tokenInfo.slotsLeft === 1 ? 'slot' : 'slots'} remaining
              </p>
            </div>
          </div>

          {(isClosed || isFull) && !submitted ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-4">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-extrabold text-[#0B1220]">
                {isClosed ? 'Registration Closed' : 'All Player Slots Filled'}
              </h2>
              <p className="text-sm text-slate-600 mt-2">
                {isClosed
                  ? 'The organizer has closed player registration for this tournament.'
                  : 'This tournament has reached its maximum number of players.'}
              </p>
            </div>
          ) : submitted ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
              <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-2xl font-extrabold text-[#0B1220]">Registration Submitted!</h2>
              <p className="text-sm text-slate-600 mt-1.5">
                Thank you, <strong className="text-[#0B1220]">{submitted.name}</strong>. Your
                registration for <span className="font-semibold">{tokenInfo.tournamentName}</span>{' '}
                is pending organizer approval.
              </p>
              <div className="mt-6 p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-left space-y-1.5">
                <p>
                  <span className="text-slate-500">Name:</span>{' '}
                  <strong className="text-[#0B1220]">{submitted.name}</strong>
                </p>
                <p>
                  <span className="text-slate-500">Age:</span>{' '}
                  <strong className="text-[#0B1220]">{submitted.age}</strong>
                </p>
                <p>
                  <span className="text-slate-500">Role:</span>{' '}
                  <strong className="text-[#0B1220]">{submitted.role}</strong>
                </p>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleTokenSubmit}
              className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-sm space-y-5"
            >
              {submitError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              {/* 1. Name */}
              <div>
                <label
                  htmlFor="player-name"
                  className="block text-sm font-semibold text-[#0B1220] mb-1.5"
                >
                  Name *
                </label>
                <input
                  id="player-name"
                  type="text"
                  required
                  minLength={2}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Enter your full name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-[#F5B301] focus:border-[#F5B301] outline-none text-sm"
                />
              </div>

              {/* 2. Age */}
              <div>
                <label
                  htmlFor="player-age"
                  className="block text-sm font-semibold text-[#0B1220] mb-1.5"
                >
                  Age *
                </label>
                <input
                  id="player-age"
                  type="number"
                  required
                  min={10}
                  max={70}
                  value={form.age}
                  onChange={(e) => setForm({ ...form, age: e.target.value })}
                  placeholder="24"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-[#F5B301] focus:border-[#F5B301] outline-none text-sm"
                />
              </div>

              {/* 3. Role */}
              <div>
                <label
                  htmlFor="player-role"
                  className="block text-sm font-semibold text-[#0B1220] mb-1.5"
                >
                  Role *
                </label>
                <select
                  id="player-role"
                  required
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-[#F5B301] focus:border-[#F5B301] outline-none text-sm"
                >
                  <option value="" disabled>
                    Select role
                  </option>
                  {roles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              {/* 4. Photo */}
              <div>
                <label className="block text-sm font-semibold text-[#0B1220] mb-1.5">
                  Photo *
                </label>
                <div className="flex items-center gap-4">
                  {photoPreview && (
                    <img
                      src={photoPreview}
                      alt="Player preview"
                      className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <label className="flex-1 cursor-pointer flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-dashed border-slate-300 hover:border-[#F5B301] hover:bg-amber-50/40 text-sm font-medium text-slate-700 transition">
                    <Upload className="w-4 h-4 text-slate-500" />
                    <span>{photoFile ? photoFile.name : 'Upload photo (JPG, PNG, WEBP)'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={handlePhotoChange}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-[#F5B301] hover:brightness-95 text-[#0B1220] font-bold text-sm transition disabled:opacity-60"
              >
                {loading ? 'Submitting...' : 'Submit'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Legacy /register route
  const legacyRoles = getRolesForSport(tournament?.sport || 'Cricket');

  if (submitted) {
    return (
      <div className="max-w-lg mx-auto py-8 px-4">
        <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">Registration Submitted!</h1>
          <p className="text-sm text-slate-600 mt-2">
            Thank you, <strong>{submitted.name}</strong>. Your profile is pending organizer approval.
          </p>
          <div className="mt-5 p-4 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-left space-y-1">
            <p><span className="text-slate-500">Role:</span> <strong>{submitted.role}</strong></p>
            <p><span className="text-slate-500">Category:</span> <strong>{submitted.category}</strong> ({formatMoney(submitted.basePrice)})</p>
            <p><span className="text-slate-500">Area:</span> <strong>{submitted.area}</strong></p>
            <p><span className="text-slate-500">Phone:</span> <strong>{submitted.phone}</strong></p>
          </div>
          <button
            onClick={() => {
              setSubmitted(null);
              setPhotoFile(null);
              setPhotoPreview('');
              setForm((f) => ({ ...f, name: '', age: '', area: '', phone: '' }));
            }}
            className="mt-6 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800"
          >
            Register Another Player
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto py-8 px-4">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center">
            <UserPlus className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Player Registration</h1>
            <p className="text-sm text-slate-500">
              {tournament ? tournament.name : 'Register for the upcoming auction'}
            </p>
          </div>
        </div>

        <form onSubmit={handleLegacySubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Rohan Kulkarni"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Role *</label>
              <select
                required
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 outline-none text-sm bg-white"
              >
                <option value="" disabled>
                  Select role
                </option>
                {legacyRoles.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Age *</label>
              <input
                type="number"
                required
                min={10}
                max={70}
                value={form.age}
                onChange={(e) => setForm({ ...form, age: e.target.value })}
                placeholder="24"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Phone Number *</label>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="9876543210"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Area / Village *</label>
              <input
                type="text"
                required
                value={form.area}
                onChange={(e) => setForm({ ...form, area: e.target.value })}
                placeholder="e.g. Shivaji Nagar"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Category *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 outline-none text-sm bg-white"
              >
                {(tournament?.basePriceCategories || [
                  { code: 'A', label: 'Marquee', price: 2000 },
                  { code: 'B', label: 'Regular', price: 1000 },
                  { code: 'C', label: 'Emerging', price: 500 },
                ]).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} – {c.label || `Category ${c.code}`} ({formatMoney(c.price)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">
              Player Photo *
            </label>
            <div className="flex items-center gap-4">
              {photoPreview && (
                <img
                  src={photoPreview}
                  alt="Preview"
                  className="w-16 h-16 rounded-xl object-cover border border-slate-200"
                />
              )}
              <label className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-slate-300 hover:border-amber-500 cursor-pointer text-sm text-slate-600 transition">
                <Upload className="w-4 h-4" />
                {photoFile ? photoFile.name : 'Choose JPG/PNG photo (max 5 MB)'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm transition disabled:opacity-60 shadow-sm"
          >
            {loading ? 'Submitting Registration...' : 'Submit Player Registration'}
          </button>
        </form>
      </div>
    </div>
  );
}
