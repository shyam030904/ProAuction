import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Gavel, AlertTriangle, Lock } from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import Spinner from '../components/Spinner';

export default function JoinCaptainPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const toast = useToast();

  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);
  const handledOAuth = useRef(false);

  useEffect(() => {
    setLoading(true);
    setError('');
    api
      .get(`/invites/info/${token}`)
      .then((res) => setInfo(res.data.invite))
      .catch((err) => setError(getErrorMessage(err, 'Invite link is invalid or unavailable')))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    let active = true;

    const claimWithSession = async (session) => {
      if (!active || !session?.access_token || handledOAuth.current) return;
      handledOAuth.current = true;
      setGoogleLoading(true);
      setError('');
      try {
        const { data } = await api.post(`/invites/claim/${token}`, {
          accessToken: session.access_token,
        });
        setSession(data.token, data.user);
        toast.success(`Welcome, Captain of ${data.user.team?.name}!`);
        navigate('/auction', { replace: true });
      } catch (err) {
        handledOAuth.current = false;
        const msg = getErrorMessage(err, 'Unable to verify captain invite');
        setError(msg);
        await supabase.auth.signOut().catch(() => {});
      } finally {
        if (active) setGoogleLoading(false);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      if (data?.session) claimWithSession(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        claimWithSession(session);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [token, navigate, setSession, toast]);

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/join/${token}`,
        },
      });
      if (oauthErr) throw oauthErr;
    } catch (err) {
      setError(err.message || 'Unable to start Google sign-in');
      setGoogleLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B1220] flex items-center justify-center p-4">
        <Spinner label="Verifying invite link..." />
      </div>
    );
  }

  const team = info?.team;
  const isRevokedOrExpired = info && (info.status === 'revoked' || info.status === 'expired');

  return (
    <div className="min-h-screen bg-[#0B1220] text-white flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white text-[#0B1220] rounded-3xl shadow-elevated p-7 sm:p-8 text-center space-y-6">
        <div className="w-12 h-12 rounded-2xl bg-[#F5B301] text-[#0B1220] flex items-center justify-center mx-auto">
          <Gavel className="w-6 h-6" />
        </div>

        {isRevokedOrExpired || (!team && error) ? (
          <div className="space-y-3">
            <div className="w-11 h-11 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              {info?.status === 'revoked' ? <Lock className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
            </div>
            <h1 className="text-xl font-extrabold">
              {info?.status === 'revoked'
                ? 'Invite Revoked'
                : info?.status === 'expired'
                ? 'Invite Expired'
                : 'Invalid Invite Link'}
            </h1>
            <p className="text-sm text-slate-600">
              {error ||
                (info?.status === 'revoked'
                  ? 'This invite link has been revoked by the organizer.'
                  : 'This invite link has expired.')}
            </p>
          </div>
        ) : (
          <>
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-amber-600">
                Captain Invite
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold mt-1">{team?.name}</h1>
            </div>

            {error && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={googleLoading}
              className="w-full py-3 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-semibold text-sm flex items-center justify-center gap-2.5 transition disabled:opacity-60"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              {googleLoading ? 'Signing in...' : 'Continue with Google'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
