import { useState } from 'react';
import {
  Play,
  Pause,
  SkipForward,
  Undo2,
  CheckCircle2,
  XCircle,
  RotateCcw,
  StepForward,
  Flag,
  RefreshCw,
  ClipboardList,
} from 'lucide-react';
import api from '../api/client';

export default function OrganizerControls({
  state,
  counts,
  approvedPlayers = [],
  soldPlayers = [],
  busy,
  onCommand,
}) {
  const [orderMode, setOrderMode] = useState(state?.orderMode || 'category');
  const [selectedPlayerId, setSelectedPlayerId] = useState('');
  const [revertPlayerId, setRevertPlayerId] = useState('');
  const [auditLogs, setAuditLogs] = useState([]);
  const [showAudit, setShowAudit] = useState(false);

  const loadAuditLog = async () => {
    if (!state?.tournamentId) return;
    try {
      const { data } = await api.get('/auction/audit-log', {
        params: { tournamentId: state.tournamentId },
      });
      setAuditLogs(data.logs || []);
      setShowAudit((v) => !v);
    } catch {
      setShowAudit((v) => !v);
    }
  };

  const status = state?.status || 'not_started';
  const hasPlayer = Boolean(state?.currentPlayer);
  const hasBids = Boolean(state?.hasBids);

  return (
    <div className="bg-[#0B0F19] text-white rounded-2xl p-4 sm:p-5 border border-slate-800 shadow-lg space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
            Organizer Control Panel
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            Queue: <span className="text-white font-semibold">{state?.queueCount ?? 0}</span> ·
            Approved: <span className="text-white font-semibold">{counts?.approved ?? 0}</span> ·
            Unsold: <span className="text-rose-400 font-semibold">{counts?.unsold ?? 0}</span>
          </p>
        </div>

        {(status === 'not_started' || status === 'finished') && (
          <div className="flex items-center gap-2">
            <select
              value={orderMode}
              onChange={(e) => setOrderMode(e.target.value)}
              disabled={busy}
              className="bg-slate-900 border border-slate-700 text-xs text-white rounded-xl px-3 py-2 focus:outline-none focus:border-amber-400"
            >
              <option value="category">Category-wise (Bat / Bowl / AR)</option>
              <option value="random">Random Order</option>
            </select>
            <button
              onClick={() => onCommand('auction:start', { orderMode })}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs transition disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" /> Start Auction
            </button>
          </div>
        )}
      </div>

      {/* Primary Live Controls */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {status === 'running' || status === 'slideshow' ? (
          <button
            onClick={() => onCommand('auction:pause')}
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-bold text-xs transition disabled:opacity-40"
          >
            <Pause className="w-3.5 h-3.5" /> Pause
          </button>
        ) : (
          <button
            onClick={() => onCommand('auction:resume')}
            disabled={busy || status !== 'paused'}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 font-bold text-xs transition disabled:opacity-40"
          >
            <Play className="w-3.5 h-3.5" /> Resume
          </button>
        )}

        <button
          onClick={() =>
            onCommand('auction:next_player', {
              playerId: selectedPlayerId || null,
            })
          }
          disabled={busy || hasPlayer || (status !== 'running' && status !== 'paused')}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 font-bold text-xs transition disabled:opacity-40"
        >
          <StepForward className="w-3.5 h-3.5 text-amber-400" /> Next Player
        </button>

        <button
          onClick={() => onCommand('auction:skip_player')}
          disabled={busy || !hasPlayer}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs transition disabled:opacity-40"
        >
          <SkipForward className="w-3.5 h-3.5" /> Skip Player
        </button>

        <button
          onClick={() => onCommand('auction:undo_bid')}
          disabled={busy || !hasPlayer || !hasBids}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 font-bold text-xs transition disabled:opacity-40"
        >
          <Undo2 className="w-3.5 h-3.5" /> Undo Bid
        </button>

        <button
          onClick={() => onCommand('auction:mark_sold')}
          disabled={busy || !hasPlayer || !hasBids}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition disabled:opacity-40"
        >
          <CheckCircle2 className="w-3.5 h-3.5" /> Mark Sold
        </button>

        <button
          onClick={() => onCommand('auction:mark_unsold')}
          disabled={busy || !hasPlayer}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white font-bold text-xs transition disabled:opacity-40"
        >
          <XCircle className="w-3.5 h-3.5" /> Mark Unsold
        </button>

        <button
          onClick={() => onCommand('auction:reauction_unsold')}
          disabled={busy || !counts?.unsold}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 font-bold text-xs transition disabled:opacity-40"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Re-auction Unsold
        </button>

        <button
          onClick={() => {
            if (window.confirm('Kya aap sure hain ki auction finish karna hai?')) {
              onCommand('auction:end');
            }
          }}
          disabled={busy || status === 'finished' || status === 'not_started'}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-rose-950 hover:bg-rose-900 text-rose-200 border border-rose-800 font-bold text-xs transition disabled:opacity-40"
        >
          <Flag className="w-3.5 h-3.5" /> End Auction
        </button>
      </div>

      {/* Optional Pick Specific Player & Revert Sold Player */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
        <div className="flex items-center gap-2">
          <select
            value={selectedPlayerId}
            onChange={(e) => setSelectedPlayerId(e.target.value)}
            disabled={busy || hasPlayer}
            className="flex-1 bg-slate-900 border border-slate-700 text-xs text-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-amber-400"
          >
            <option value="">Auto next from queue</option>
            {approvedPlayers.map((p) => (
              <option key={p._id || p.id} value={p._id || p.id}>
                {p.name} ({p.role})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={revertPlayerId}
            onChange={(e) => setRevertPlayerId(e.target.value)}
            disabled={busy || soldPlayers.length === 0}
            className="flex-1 bg-slate-900 border border-slate-700 text-xs text-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-amber-400"
          >
            <option value="">Revert sold player...</option>
            {soldPlayers.map((p) => (
              <option key={p._id || p.id} value={p._id || p.id}>
                {p.name} — ₹{Number(p.soldPrice || 0).toLocaleString('en-IN')}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              if (!revertPlayerId) return;
              onCommand('auction:revert_sold', { playerId: revertPlayerId });
              setRevertPlayerId('');
            }}
            disabled={busy || !revertPlayerId}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-bold text-xs transition disabled:opacity-40"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Revert
          </button>
          <button
            type="button"
            onClick={loadAuditLog}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs transition"
          >
            <ClipboardList className="w-3.5 h-3.5 text-amber-400" /> Audit
          </button>
        </div>
      </div>

      {showAudit && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-1.5 max-h-48 overflow-y-auto text-xs">
          <p className="text-[11px] font-bold uppercase text-amber-400">Audit Log</p>
          {auditLogs.length === 0 ? (
            <p className="text-slate-500">No audit entries yet.</p>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="flex items-center justify-between text-slate-300 border-b border-slate-800/70 pb-1">
                <span>
                  <strong className="text-white">{log.action}</strong> by {log.actor_name}
                </span>
                <span className="text-slate-500 text-[10px]">
                  {new Date(log.created_at).toLocaleTimeString()}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
