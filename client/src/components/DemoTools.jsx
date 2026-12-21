import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FlaskConical, Trash2, UploadCloud } from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function DemoTools({ onUpdated }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (!isAdmin) return;
    api
      .get('/demo/status')
      .then((res) => setEnabled(Boolean(res.data?.enabled)))
      .catch(() => setEnabled(false));
  }, [isAdmin]);

  if (!isAdmin || !enabled) return null;

  const handleLoad = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/demo/seed');
      if (data?.counts?.teams !== 4 || data?.counts?.players !== 28) {
        toast.error('Demo data verification failed');
        return;
      }
      toast.success(data.message || 'Demo data loaded (4 captains, 28 players)!');
      navigate('/my-tournaments');
      if (onUpdated) onUpdated();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('This deletes only the [DEMO] tournament and everything in it')) {
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.delete('/demo');
      toast.success(data.message || 'Demo data deleted');
      if (onUpdated) onUpdated();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-soft flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
          <FlaskConical className="w-4 h-4" />
        </div>
        <div>
          <h3 className="text-sm font-extrabold text-slate-900">Demo data (testing only)</h3>
          <p className="text-xs text-slate-500">
            Load or remove a practice tournament with 4 captains and 28 players.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={handleLoad}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B1220] hover:bg-slate-800 text-white text-xs font-bold transition disabled:opacity-60"
        >
          <UploadCloud className="w-3.5 h-3.5 text-[#F5B301]" />
          {busy ? 'Working...' : 'Load demo data'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={handleDelete}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition disabled:opacity-60"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Delete demo data
        </button>
      </div>
    </div>
  );
}
