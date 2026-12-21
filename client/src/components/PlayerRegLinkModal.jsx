import { useEffect, useState } from 'react';
import { X, Link2, Copy, Check, Lock, Unlock } from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { useToast } from '../context/ToastContext';

export default function PlayerRegLinkModal({ tournament, open: isModalOpen, onClose, onUpdated }) {
  const toast = useToast();
  const [linkData, setLinkData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isModalOpen || !tournament?._id) return;
    setLoading(true);
    api
      .post(`/tournaments/${tournament._id}/player-link`)
      .then((res) => {
        setLinkData({ token: res.data.token, open: res.data.open });
        if (res.data.tournament && onUpdated) onUpdated(res.data.tournament);
      })
      .catch((err) => toast.error(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [isModalOpen, tournament?._id]);

  if (!isModalOpen || !tournament) return null;

  const fullUrl = linkData?.token
    ? `${window.location.origin}/player-register/${linkData.token}`
    : '';

  const handleCopy = async () => {
    if (!fullUrl) return;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      toast.success('Player registration link copied!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Unable to copy link');
    }
  };

  const handleToggleOpen = async () => {
    if (!linkData) return;
    const nextOpen = !linkData.open;
    setToggling(true);
    try {
      const { data } = await api.patch(`/tournaments/${tournament._id}/player-link`, {
        open: nextOpen,
      });
      setLinkData({ token: data.token, open: data.open });
      if (data.tournament && onUpdated) onUpdated(data.tournament);
      toast.success(nextOpen ? 'Player registration opened' : 'Player registration closed');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200">
        <div className="flex items-center justify-between px-6 py-4 bg-[#0B1220] text-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#F5B301] text-[#0B1220] flex items-center justify-center">
              <Link2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">Player Registration Link</h3>
              <p className="text-xs text-slate-300">
                Share one link so players can register for this tournament
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {loading ? (
            <p className="text-sm text-slate-500 text-center py-6">Loading registration link...</p>
          ) : (
            <>
              <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2.5">
                  {linkData?.open ? (
                    <Unlock className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Lock className="w-4 h-4 text-rose-600" />
                  )}
                  <div>
                    <p className="text-sm font-bold text-[#0B1220]">
                      Registration is {linkData?.open ? 'Open' : 'Closed'}
                    </p>
                    <p className="text-xs text-slate-500">
                      {linkData?.open
                        ? 'Players can submit registrations using this link.'
                        : 'New submissions are paused.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleToggleOpen}
                  disabled={toggling}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition disabled:opacity-60 ${
                    linkData?.open
                      ? 'bg-rose-100 hover:bg-rose-200 text-rose-800'
                      : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800'
                  }`}
                >
                  {toggling ? 'Updating...' : linkData?.open ? 'Close Link' : 'Open Link'}
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Shareable URL
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={fullUrl}
                    className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#F5B301] hover:brightness-95 text-[#0B1220] font-bold text-xs shrink-0"
                  >
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
