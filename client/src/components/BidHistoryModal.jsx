import { useEffect, useState } from 'react';
import { X, History } from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { formatMoney, formatTime } from '../utils/format';
import Avatar from './Avatar';

export default function BidHistoryModal({ playerId, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!playerId) return;
    setLoading(true);
    setError('');
    api
      .get(`/results/player/${playerId}/bids`)
      .then((res) => setData(res.data))
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [playerId]);

  if (!playerId) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-amber-500" />
            <h3 className="font-bold text-slate-900">Bid Audit Log</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {loading ? (
            <p className="text-sm text-slate-500 text-center py-8">Loading bids...</p>
          ) : error ? (
            <p className="text-sm text-rose-600 text-center py-8">{error}</p>
          ) : (
            <>
              <div className="flex items-center gap-3 pb-4 mb-4 border-b border-slate-100">
                <Avatar src={data.player.photo} name={data.player.name} size="md" />
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-slate-900 truncate">{data.player.name}</p>
                  <p className="text-xs text-slate-500">
                    {data.player.role} • Cat {data.player.category} • Base{' '}
                    {formatMoney(data.player.basePrice)}
                  </p>
                </div>
                {data.player.soldPrice != null && (
                  <div className="text-right">
                    <p className="text-xs text-emerald-700 font-semibold uppercase">Sold</p>
                    <p className="font-bold text-emerald-700 tabular-nums">
                      {formatMoney(data.player.soldPrice)}
                    </p>
                  </div>
                )}
              </div>

              {data.bids.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">
                  No bids recorded for this player.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.bids.map((bid, idx) => (
                    <div
                      key={bid._id}
                      className={`flex items-center justify-between p-3 rounded-xl border ${
                        idx === 0
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-8 h-8 rounded-lg text-white text-xs font-bold flex items-center justify-center shrink-0"
                          style={{ backgroundColor: bid.teamId?.color || '#334155' }}
                        >
                          {bid.teamId?.shortName || 'TM'}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {bid.teamId?.name || 'Unknown Team'}
                          </p>
                          <p className="text-xs text-slate-500">{formatTime(bid.timestamp)}</p>
                        </div>
                      </div>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatMoney(bid.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
