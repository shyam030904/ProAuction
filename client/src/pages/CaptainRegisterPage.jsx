import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Gavel, CheckCircle2, AlertTriangle, Upload, Lock } from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import Spinner from '../components/Spinner';
import { getRolesForSport } from '../utils/roles';

export default function CaptainRegisterPage() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [captainName, setCaptainName] = useState('');
  const [captainRole, setCaptainRole] = useState('');
  const [captainPhoto, setCaptainPhoto] = useState(null);
  const [captainPhotoPreview, setCaptainPhotoPreview] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamLogo, setTeamLogo] = useState(null);
  const [teamLogoPreview, setTeamLogoPreview] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [registeredTeam, setRegisteredTeam] = useState(null);

  useEffect(() => {
    setLoading(true);
    setLoadError('');
    api
      .get(`/public/captain-register/${token}`)
      .then((res) => {
        setInfo(res.data);
        setCaptainRole('');
      })
      .catch((err) => {
        setLoadError(getErrorMessage(err, 'Registration link is invalid or unavailable'));
      })
      .finally(() => setLoading(false));
  }, [token]);

  const handleFileChange = (file, setFile, setPreview) => {
    if (!file) return;
    setFile(file);
    const reader = new FileReader();
    reader.onload = () => setPreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');

    if (!captainPhoto) {
      setSubmitError('Please upload a captain photo.');
      return;
    }
    if (!teamLogo) {
      setSubmitError('Please upload a team logo.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('captainName', captainName.trim());
      fd.append('captainRole', captainRole);
      fd.append('captainPhoto', captainPhoto);
      fd.append('teamName', teamName.trim());
      fd.append('teamLogo', teamLogo);

      const { data } = await api.post(`/public/captain-register/${token}`, fd);
      setRegisteredTeam(data.team);
    } catch (err) {
      setSubmitError(getErrorMessage(err, 'Failed to register team'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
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

  const isClosed = !info.open;
  const isFull = info.slotsLeft <= 0;
  const roles = getRolesForSport(info.sport);

  return (
    <div className="min-h-screen bg-[#F6F7FB] py-6 px-4 sm:py-10">
      <div className="max-w-xl mx-auto space-y-4">
        {/* Google-Form style header card */}
        <div className="bg-[#0B1220] text-white rounded-2xl overflow-hidden shadow-elevated">
          <div className="h-2 bg-[#F5B301]" />
          <div className="p-6 sm:p-7">
            <div className="flex items-center gap-2.5 mb-3">
              <div className="w-8 h-8 rounded-lg bg-[#F5B301] text-[#0B1220] flex items-center justify-center">
                <Gavel className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold uppercase tracking-[0.14em] text-[#F5B301]">
                Captain & Team Registration
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {info.tournamentName}
            </h1>
            <p className="text-sm text-slate-300 mt-1">
              {info.sport} • {info.slotsLeft} team {info.slotsLeft === 1 ? 'slot' : 'slots'} remaining
            </p>
          </div>
        </div>

        {/* Closed / Full state */}
        {(isClosed || isFull) && !registeredTeam ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-4">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-extrabold text-[#0B1220]">
              {isClosed ? 'Registration Closed' : 'All Team Slots Filled'}
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              {isClosed
                ? 'The organizer has closed captain registration for this tournament.'
                : 'This tournament has reached its maximum number of teams.'}
            </p>
          </div>
        ) : registeredTeam ? (
          /* Success screen */
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
            <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-extrabold text-[#0B1220]">Registration Complete!</h2>
            <p className="text-sm text-slate-600 mt-1.5">
              Your team <span className="font-bold text-[#0B1220]">{registeredTeam.name}</span> has been registered for{' '}
              <span className="font-semibold">{info.tournamentName}</span>.
            </p>
            <div className="mt-6 p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-left space-y-1.5">
              <p>
                <span className="text-slate-500">Captain:</span>{' '}
                <strong className="text-[#0B1220]">{registeredTeam.ownerName}</strong>
              </p>
              <p>
                <span className="text-slate-500">Role:</span>{' '}
                <strong className="text-[#0B1220]">{registeredTeam.captainRole}</strong>
              </p>
              <p>
                <span className="text-slate-500">Team:</span>{' '}
                <strong className="text-[#0B1220]">{registeredTeam.name}</strong>
              </p>
            </div>
          </div>
        ) : (
          /* Registration Form */
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-sm space-y-5"
          >
            {submitError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {/* 1. Captain name */}
            <div>
              <label
                htmlFor="captain-name"
                className="block text-sm font-semibold text-[#0B1220] mb-1.5"
              >
                Captain Name *
              </label>
              <input
                id="captain-name"
                type="text"
                required
                minLength={2}
                value={captainName}
                onChange={(e) => setCaptainName(e.target.value)}
                placeholder="Enter captain full name"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-[#F5B301] focus:border-[#F5B301] outline-none text-sm"
              />
            </div>

            {/* 2. Captain role (dropdown) */}
            <div>
              <label
                htmlFor="captain-role"
                className="block text-sm font-semibold text-[#0B1220] mb-1.5"
              >
                Captain Role *
              </label>
              <select
                id="captain-role"
                required
                value={captainRole}
                onChange={(e) => setCaptainRole(e.target.value)}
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

            {/* 3. Captain photo */}
            <div>
              <label className="block text-sm font-semibold text-[#0B1220] mb-1.5">
                Captain Photo *
              </label>
              <div className="flex items-center gap-4">
                {captainPhotoPreview && (
                  <img
                    src={captainPhotoPreview}
                    alt="Captain preview"
                    className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                )}
                <label className="flex-1 cursor-pointer flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-dashed border-slate-300 hover:border-[#F5B301] hover:bg-amber-50/40 text-sm font-medium text-slate-700 transition">
                  <Upload className="w-4 h-4 text-slate-500" />
                  <span>{captainPhoto ? captainPhoto.name : 'Upload captain photo (JPG, PNG, WEBP)'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) =>
                      handleFileChange(
                        e.target.files?.[0],
                        setCaptainPhoto,
                        setCaptainPhotoPreview
                      )
                    }
                  />
                </label>
              </div>
            </div>

            {/* 4. Team name */}
            <div>
              <label
                htmlFor="team-name"
                className="block text-sm font-semibold text-[#0B1220] mb-1.5"
              >
                Team Name *
              </label>
              <input
                id="team-name"
                type="text"
                required
                minLength={2}
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Enter your team name"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-[#F5B301] focus:border-[#F5B301] outline-none text-sm"
              />
            </div>

            {/* 5. Team logo */}
            <div>
              <label className="block text-sm font-semibold text-[#0B1220] mb-1.5">
                Team Logo *
              </label>
              <div className="flex items-center gap-4">
                {teamLogoPreview && (
                  <img
                    src={teamLogoPreview}
                    alt="Team logo preview"
                    className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                )}
                <label className="flex-1 cursor-pointer flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-dashed border-slate-300 hover:border-[#F5B301] hover:bg-amber-50/40 text-sm font-medium text-slate-700 transition">
                  <Upload className="w-4 h-4 text-slate-500" />
                  <span>{teamLogo ? teamLogo.name : 'Upload team logo (JPG, PNG, WEBP)'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) =>
                      handleFileChange(e.target.files?.[0], setTeamLogo, setTeamLogoPreview)
                    }
                  />
                </label>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#F5B301] hover:brightness-95 text-[#0B1220] font-bold text-sm transition disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
