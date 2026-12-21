import { useEffect, useState } from 'react';
import {
  X,
  Link2,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { useToast } from '../context/ToastContext';
import { formatTime } from '../utils/format';
import Avatar from './Avatar';

export default function InviteLinkModal({ team, onClose }) {
  const toast = useToast();
  const [invite, setInvite] = useState(null);
  const [invitedEmail, setInvitedEmail] = useState('');
  const [editingEmail, setEditingEmail] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!team?._id) return;
    setLoading(true);
    setEditingEmail(false);
    api
      .get('/invites', { params: { teamId: team._id } })
      .then((res) => {
        const list = res.data.invites || [];
        const latest = list[0] || null;
        setInvite(latest);
        setInvitedEmail(latest?.invitedEmail || '');
      })
      .catch((err) => toast.error(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [team?._id]);

  if (!team) return null;

  const fullUrl = invite ? `${window.location.origin}/join/${invite.token}` : '';

  const generateLink = async (e) => {
    if (e) e.preventDefault();
    const cleanEmail = invitedEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      toast.error("Please enter a valid captain's email");
      return;
    }
    if (
      invite &&
      invite.status !== 'revoked' &&
      !window.confirm(
        'Generating a new link will invalidate the old link. Continue?'
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post('/invites/generate', {
        teamId: team._id,
        invitedEmail: cleanEmail,
      });
      setInvite(data.invite);
      setInvitedEmail(data.invite.invitedEmail || cleanEmail);
      setEditingEmail(false);
      setCopied(false);
      toast.success('Captain invite link ready!');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const revokeLink = async () => {
    if (!invite?._id) return;
    if (!window.confirm('Revoke this invite link?')) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/invites/${invite._id}/revoke`);
      setInvite(data.invite);
      toast.success(data.message || 'Invite link revoked');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!fullUrl) return;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      toast.success('Invite link copied!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy automatically. Please copy the link manually.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl shadow-elevated w-full max-w-lg max-h-[92vh] overflow-y-auto animate-fade-in">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar
              src={team.logo}
              name={team.shortName || team.name}
              size="sm"
              color={team.color || '#0f172a'}
            />
            <div className="min-w-0">
              <h3 className="font-extrabold text-slate-900 truncate">Invite Captain</h3>
              <p className="text-xs text-slate-500 truncate">{team.name}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {loading ? (
            <p className="text-sm text-slate-500 text-center py-6">Loading invite status...</p>
          ) : invite && !editingEmail ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Status
                </span>
                {invite.status === 'active' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold">
                    <Clock className="w-3.5 h-3.5" /> Pending
                  </span>
                )}
                {invite.status === 'claimed' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Joined
                    {invite.claimedAt ? ` (${formatTime(invite.claimedAt)})` : ''}
                  </span>
                )}
                {invite.status === 'revoked' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-bold">
                    Revoked
                  </span>
                )}
              </div>

              <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <span className="text-slate-500">Invited email: </span>
                <strong className="text-slate-900">{invite.invitedEmail || '—'}</strong>
              </div>

              {invite.status !== 'revoked' && (
                <div className="flex items-center gap-2 p-2.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <Link2 className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
                  <input
                    type="text"
                    readOnly
                    value={fullUrl}
                    className="flex-1 min-w-0 bg-transparent text-xs font-mono text-slate-800 outline-none"
                    onFocus={(e) => e.target.select()}
                  />
                  <button
                    type="button"
                    onClick={copyLink}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0 transition"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setEditingEmail(true)}
                  className="flex-1 py-3 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm inline-flex items-center justify-center gap-2 transition disabled:opacity-50"
                >
                  <RefreshCw className="w-4 h-4" />
                  Change email / Regenerate link
                </button>
                {invite.status !== 'revoked' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={revokeLink}
                    className="py-3 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-sm inline-flex items-center justify-center gap-2 transition disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                    Revoke
                  </button>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={generateLink} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Captain&apos;s Email *
                </label>
                <input
                  type="email"
                  required
                  value={invitedEmail}
                  onChange={(e) => setInvitedEmail(e.target.value)}
                  placeholder="captain@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-400 focus:border-amber-400 outline-none text-sm"
                />
              </div>
              <div className="flex gap-2">
                {invite && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEmail(false);
                      setInvitedEmail(invite.invitedEmail || '');
                    }}
                    className="px-4 py-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm inline-flex items-center justify-center gap-2 transition disabled:opacity-50"
                >
                  <Link2 className="w-4 h-4" />
                  {busy ? 'Generating...' : 'Generate Invite Link'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
