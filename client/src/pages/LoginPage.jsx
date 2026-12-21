import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Gavel,
  Trophy,
  User,
  Eye,
  EyeOff,
  AlertCircle,
  Dribbble,
  CircleDot,
  Medal,
  Award,
} from 'lucide-react';
import { getErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';

export default function LoginPage() {
  const { user, loading: authLoading, login, register, loginWithGoogleToken } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const handledOAuth = useRef(false);

  const from = location.state?.from;

  const redirectAfterLogin = (loggedInUser) => {
    if (from && from !== '/' && from !== '/login') {
      navigate(from, { replace: true });
    } else if (loggedInUser?.role === 'owner') {
      navigate('/auction', { replace: true });
    } else {
      navigate('/overview', { replace: true });
    }
  };

  useEffect(() => {
    if (!authLoading && user) {
      redirectAfterLogin(user);
    }
  }, [authLoading, user]);

  useEffect(() => {
    let active = true;

    const handleSession = async (session) => {
      if (!active || !session?.access_token || handledOAuth.current) return;
      handledOAuth.current = true;
      setGoogleLoading(true);
      setErrorMsg('');
      try {
        const loggedInUser = await loginWithGoogleToken(session.access_token);
        toast.success(`Welcome, ${loggedInUser.name}!`);
        redirectAfterLogin(loggedInUser);
      } catch (err) {
        handledOAuth.current = false;
        const msg = getErrorMessage(err, 'Google sign-in failed');
        setErrorMsg(msg);
        toast.error(msg);
      } finally {
        if (active) setGoogleLoading(false);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      if (data?.session) handleSession(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        handleSession(session);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [loginWithGoogleToken]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (mode === 'register' && name.trim().length < 2) {
      setErrorMsg('Please enter your full name (at least 2 characters)');
      return;
    }
    if (!email.trim() || !password) {
      setErrorMsg('Please enter both email and password');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setErrorMsg('Password must be at least 6 characters');
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'register') {
        const createdUser = await register(name.trim(), email.trim(), password);
        toast.success(`Welcome, ${createdUser.name}!`);
        redirectAfterLogin(createdUser);
      } else {
        const loggedInUser = await login(email.trim(), password);
        toast.success(`Welcome back, ${loggedInUser.name}!`);
        redirectAfterLogin(loggedInUser);
      }
    } catch (err) {
      const msg = getErrorMessage(
        err,
        mode === 'register' ? 'Unable to create account' : 'Incorrect email or password'
      );
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setGoogleLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/`,
        },
      });
      if (error) throw error;
    } catch (err) {
      const msg = err.message || 'Unable to start Google sign-in';
      setErrorMsg(msg);
      toast.error(msg);
      setGoogleLoading(false);
    }
  };

  return (
    <div className="bg-[#f8f9ff] text-[#0b1c30] min-h-screen flex flex-col antialiased selection:bg-[#febb14] selection:text-[#271900]">
      <main className="flex-1 flex flex-col lg:flex-row min-h-[calc(100vh-73px)]">
        {/* Mobile Slim Dark Navy Hero Banner (< lg) */}
        <header className="lg:hidden relative px-6 pt-8 pb-10 overflow-hidden bg-[#151b2a]">
          <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-[#febb14] opacity-20 blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#febb14]/30 to-transparent pointer-events-none" />
          <div className="relative z-10 flex flex-col gap-3">
            <div className="inline-flex items-center">
              <div className="w-8 h-8 rounded-lg bg-[#febb14]/15 border border-[#febb14]/30 flex items-center justify-center text-[#febb14]">
                <Gavel className="w-4 h-4" />
              </div>
              <div className="w-8 h-8 rounded-lg bg-[#febb14]/15 border border-[#febb14]/30 flex items-center justify-center text-[#febb14] -ml-1">
                <Trophy className="w-4 h-4" />
              </div>
            </div>
            <h1 className="text-[20px] leading-[28px] font-semibold text-white tracking-tight">
              Run your sports auction in minutes.
            </h1>
          </div>
        </header>

        {/* Desktop Left 55% Hero Panel (lg+) */}
        <section className="hidden lg:flex relative w-full lg:w-[55%] bg-[#0b1c30] text-white overflow-hidden flex-col justify-between p-12 lg:p-16">
          <div className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#febb14]/15 blur-3xl" />
          <div className="pointer-events-none absolute bottom-12 right-12 w-80 h-80 rounded-full bg-[#febb14]/10 blur-3xl" />

          {/* Brand */}
          <div className="relative z-10 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#febb14] flex items-center justify-center text-[#271900]">
              <Gavel className="w-5 h-5" />
            </div>
            <span className="text-[20px] leading-[28px] font-semibold text-white tracking-tight">
              AuctionArena
            </span>
          </div>

          {/* Center Floating Cards Illustration */}
          <div className="relative z-10 my-12 lg:my-0 flex items-center justify-center">
            <div className="relative w-full max-w-md h-80 flex items-center justify-center">
              {/* Floating ambient icons */}
              <div className="animate-float-slow absolute top-2 left-6 w-11 h-11 rounded-xl bg-[#151b2a]/90 border border-[#76777d]/30 flex items-center justify-center text-[#febb14] shadow-lg">
                <Award className="w-5 h-5" />
              </div>
              <div className="animate-float-reverse absolute top-6 right-8 w-11 h-11 rounded-xl bg-[#151b2a]/90 border border-[#76777d]/30 flex items-center justify-center text-white/90 shadow-lg">
                <Dribbble className="w-5 h-5" />
              </div>
              <div className="animate-float-reverse absolute bottom-6 left-10 w-10 h-10 rounded-xl bg-[#151b2a]/90 border border-[#76777d]/30 flex items-center justify-center text-white/80 shadow-lg">
                <CircleDot className="w-5 h-5" />
              </div>
              <div className="animate-float-slow absolute bottom-4 right-10 w-12 h-12 rounded-xl bg-[#febb14]/20 border border-[#febb14]/40 flex items-center justify-center text-[#febb14] shadow-lg">
                <Trophy className="w-6 h-6" />
              </div>

              {/* Fanned 3 Player Cards */}
              <div className="relative flex items-center justify-center">
                {/* Left Card */}
                <div className="w-40 h-52 rounded-xl bg-[#151b2a] border border-[#76777d]/40 p-4 flex flex-col justify-between shadow-2xl -rotate-12 -translate-x-10 translate-y-2 transition-transform duration-300 hover:-translate-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] leading-[14px] font-semibold tracking-[0.04em] uppercase text-[#febb14] bg-[#febb14]/15 px-2 py-0.5 rounded-full">
                      Forward
                    </span>
                    <Dribbble className="w-4 h-4 text-white/60" />
                  </div>
                  <div>
                    <p className="text-[12px] leading-[16px] font-medium text-white/60">Base Bid</p>
                    <p className="text-[20px] leading-[28px] font-semibold text-white">$120K</p>
                  </div>
                </div>

                {/* Center Highlight Card */}
                <div className="relative z-20 w-44 h-56 rounded-xl bg-[#213145] border border-[#febb14]/60 p-4 flex flex-col justify-between shadow-2xl transition-transform duration-300 hover:-translate-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] leading-[14px] font-semibold tracking-[0.04em] uppercase text-[#271900] bg-[#febb14] px-2.5 py-0.5 rounded-full">
                      Live Bid
                    </span>
                    <Medal className="w-4 h-4 text-[#febb14]" />
                  </div>
                  <div className="my-auto py-2">
                    <div className="w-12 h-12 rounded-full bg-[#febb14]/15 border border-[#febb14]/40 flex items-center justify-center text-[#febb14] mb-2">
                      <User className="w-6 h-6" />
                    </div>
                    <p className="text-[16px] leading-[24px] font-semibold text-white">A. Sharma</p>
                    <p className="text-[12px] leading-[16px] font-medium text-white/70">
                      All-Rounder • Cap #07
                    </p>
                  </div>
                  <div className="pt-2 border-t border-[#76777d]/30 flex items-center justify-between">
                    <span className="text-[12px] leading-[16px] font-medium text-white/70">
                      Current
                    </span>
                    <span className="text-[20px] leading-[28px] font-semibold text-[#febb14]">
                      $450K
                    </span>
                  </div>
                </div>

                {/* Right Card */}
                <div className="w-40 h-52 rounded-xl bg-[#151b2a] border border-[#76777d]/40 p-4 flex flex-col justify-between shadow-2xl rotate-12 translate-x-10 translate-y-3 transition-transform duration-300 hover:-translate-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] leading-[14px] font-semibold tracking-[0.04em] uppercase text-white/80 bg-white/10 px-2 py-0.5 rounded-full">
                      Guard
                    </span>
                    <CircleDot className="w-4 h-4 text-white/60" />
                  </div>
                  <div>
                    <p className="text-[12px] leading-[16px] font-medium text-white/60">Sold To</p>
                    <p className="text-[20px] leading-[28px] font-semibold text-white">Titans FC</p>
                  </div>
                </div>

                {/* Floating Gavel Badge */}
                <div className="absolute -bottom-5 -right-8 z-30 w-16 h-16 rounded-2xl bg-[#febb14] text-[#271900] flex items-center justify-center shadow-2xl rotate-12 border-4 border-[#0b1c30]">
                  <Gavel className="w-8 h-8" />
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Hero Headline */}
          <div className="relative z-10 max-w-lg">
            <h1 className="text-[48px] leading-[56px] tracking-[-0.02em] font-bold text-white">
              Run your sports auction in minutes.
            </h1>
            <p className="mt-4 text-[16px] leading-[24px] text-white/80">
              Create tournaments, add players, and bid live. Any sport, any league.
            </p>
          </div>
        </section>

        {/* Right 45% (Desktop) / Rounded-t-2xl Full-width (Mobile) Sign-In Section */}
        <section className="flex-1 w-full lg:w-[45%] bg-white lg:bg-[#f8f9ff] rounded-t-2xl lg:rounded-none -mt-3 lg:mt-0 relative z-10 flex flex-col items-center justify-center px-6 pt-7 pb-10 sm:p-10 lg:p-12 shadow-sm lg:shadow-none">
          <div className="w-full max-w-[420px] bg-white lg:rounded-xl lg:border lg:border-[#c6c6cc]/60 lg:shadow-lg lg:shadow-[#0b1c30]/5 lg:p-8">
            {/* Logo & Name */}
            <div className="flex items-center gap-2.5 mb-6">
              <div className="w-9 h-9 rounded-lg bg-[#0b1c30] text-[#febb14] flex items-center justify-center relative">
                <Gavel className="w-[18px] h-[18px]" />
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-[#febb14] text-[#271900] rounded-full flex items-center justify-center">
                  <Trophy className="w-2.5 h-2.5" />
                </span>
              </div>
              <span className="text-[16px] leading-[24px] font-bold text-[#0b1c30] tracking-tight">
                AuctionArena
              </span>
            </div>

            <h2 className="text-[24px] leading-[32px] tracking-[-0.01em] font-semibold text-[#0b1c30]">
              {mode === 'register' ? 'Create your account' : 'Welcome back'}
            </h2>
            <p className="mt-1 text-[14px] leading-[20px] text-[#45474c]">
              {mode === 'register'
                ? 'Create a user account to manage tournament auctions'
                : 'Sign in to manage your tournament auctions'}
            </p>

            {/* Google Sign-In */}
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={submitting || googleLoading}
              className="mt-6 w-full min-h-[48px] lg:min-h-[44px] px-4 rounded-lg bg-white border border-[#c6c6cc] text-[#0b1c30] text-[14px] leading-[20px] font-semibold flex items-center justify-center gap-3 hover:bg-[#eff4ff] active:scale-[0.99] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#febb14] disabled:opacity-75 disabled:cursor-not-allowed"
            >
              {googleLoading ? (
                <span className="w-4 h-4 border-2 border-[#c6c6cc] border-t-[#0b1c30] rounded-full animate-spin" />
              ) : (
                <svg aria-hidden="true" className="w-5 h-5" viewBox="0 0 24 24">
                  <path
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    fill="#EA4335"
                  />
                </svg>
              )}
              <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
            </button>

            {/* Divider */}
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#c6c6cc]/70" />
              <span className="text-[12px] leading-[16px] font-medium text-[#45474c]">or</span>
              <div className="h-px flex-1 bg-[#c6c6cc]/70" />
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {errorMsg && (
                <div className="rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/20 px-3.5 py-2.5 flex items-center gap-2 text-[#93000a]">
                  <AlertCircle className="w-[18px] h-[18px] shrink-0 text-[#ba1a1a]" />
                  <span className="text-[12px] leading-[16px] font-medium">{errorMsg}</span>
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="name"
                    className="block text-[14px] leading-[20px] font-medium text-[#0b1c30] mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="Alex Morgan"
                    className={`w-full min-h-[48px] lg:min-h-[44px] px-3.5 rounded-lg bg-white border text-[#0b1c30] text-[14px] leading-[20px] placeholder:text-[#76777d] focus:outline-none focus:border-[#febb14] focus:ring-2 focus:ring-[#febb14]/40 transition-all duration-150 ${
                      errorMsg ? 'border-[#ba1a1a]' : 'border-[#c6c6cc]'
                    }`}
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="email"
                  className="block text-[14px] leading-[20px] font-medium text-[#0b1c30] mb-1.5"
                >
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="you@example.com"
                  className={`w-full min-h-[48px] lg:min-h-[44px] px-3.5 rounded-lg bg-white border text-[#0b1c30] text-[14px] leading-[20px] placeholder:text-[#76777d] focus:outline-none focus:border-[#febb14] focus:ring-2 focus:ring-[#febb14]/40 transition-all duration-150 ${
                    errorMsg ? 'border-[#ba1a1a]' : 'border-[#c6c6cc]'
                  }`}
                />
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="block text-[14px] leading-[20px] font-medium text-[#0b1c30] mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="••••••••"
                    className={`w-full min-h-[48px] lg:min-h-[44px] pl-3.5 pr-11 rounded-lg bg-white border text-[#0b1c30] text-[14px] leading-[20px] placeholder:text-[#76777d] focus:outline-none focus:border-[#febb14] focus:ring-2 focus:ring-[#febb14]/40 transition-all duration-150 ${
                      errorMsg ? 'border-[#ba1a1a]' : 'border-[#c6c6cc]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label="Toggle password visibility"
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-[#45474c] hover:text-[#0b1c30] transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {mode === 'login' && (
                <div className="flex justify-end">
                  <a
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      toast.info('Contact your tournament organizer to reset your password.');
                    }}
                    className="text-[12px] leading-[16px] font-medium text-[#45474c] hover:text-[#7b5800] transition-colors"
                  >
                    Forgot password?
                  </a>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || googleLoading}
                className="w-full min-h-[48px] lg:min-h-[44px] px-4 rounded-lg bg-[#febb14] text-[#271900] text-[14px] leading-[20px] font-semibold flex items-center justify-center gap-2 hover:brightness-95 active:scale-[0.99] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#0b1c30] focus:ring-offset-2 disabled:opacity-80 disabled:cursor-not-allowed"
              >
                {submitting && (
                  <span className="w-4 h-4 border-2 border-[#271900]/30 border-t-[#271900] rounded-full animate-spin" />
                )}
                <span>
                  {submitting
                    ? mode === 'register'
                      ? 'Creating account...'
                      : 'Signing in...'
                    : mode === 'register'
                    ? 'Create account'
                    : 'Sign in'}
                </span>
              </button>
            </form>

            <p className="mt-6 text-center text-[14px] leading-[20px] text-[#45474c]">
              {mode === 'register' ? 'Already have an account? ' : 'New here? '}
              <button
                type="button"
                onClick={() => {
                  setMode((m) => (m === 'login' ? 'register' : 'login'));
                  setErrorMsg('');
                }}
                className="font-semibold text-[#0b1c30] hover:underline"
              >
                {mode === 'register' ? 'Sign in' : 'Create an account'}
              </button>
            </p>
            <p className="mt-4 text-center text-[11px] leading-[14px] text-[#76777d]">
              By continuing, you agree to our Terms and Privacy Policy.
            </p>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-[#f8f9ff] border-t border-[#c6c6cc] w-full">
        <div className="w-full max-w-7xl mx-auto px-4 md:px-8 py-6 flex flex-col sm:flex-row justify-between items-center gap-4">
          <p className="text-[14px] leading-[20px] text-[#45474c]">
            © {new Date().getFullYear()} AuctionArena. All rights reserved.
          </p>
          <nav className="flex items-center gap-6">
            <a
              href="#"
              onClick={(e) => e.preventDefault()}
              className="text-[12px] leading-[16px] font-medium text-[#45474c] hover:text-[#0b1c30] transition-colors duration-200"
            >
              Privacy Policy
            </a>
            <a
              href="#"
              onClick={(e) => e.preventDefault()}
              className="text-[12px] leading-[16px] font-medium text-[#45474c] hover:text-[#0b1c30] transition-colors duration-200"
            >
              Terms of Service
            </a>
            <a
              href="#"
              onClick={(e) => e.preventDefault()}
              className="text-[12px] leading-[16px] font-medium text-[#45474c] hover:text-[#0b1c30] transition-colors duration-200"
            >
              Help
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
