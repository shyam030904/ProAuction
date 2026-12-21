import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Gavel, ArrowLeft, Maximize, Volume2, VolumeX, Flame } from 'lucide-react';
import api from '../api/client';
import { useSocket } from '../context/SocketContext';
import { useAuctionTimer } from '../hooks/useAuctionTimer';
import { formatMoney } from '../utils/format';
import { playBidSound, playSoldSound, playUnsoldSound } from '../utils/sound';
import Avatar from '../components/Avatar';

export default function DisplayModePage() {
  const { socket, connected } = useSocket();
  const [snapshot, setSnapshot] = useState(null);
  const [overlay, setOverlay] = useState(null);
  const [soundOn, setSoundOn] = useState(true);

  const fetchState = useCallback(async () => {
    try {
      const { data } = await api.get('/auction/state');
      setSnapshot(data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  useEffect(() => {
    if (!socket) return;
    socket.emit('auction:join', {});

    const onState = (data) => setSnapshot(data);
    const onBid = () => soundOn && playBidSound();
    const onSold = (outcome) => {
      setOverlay(outcome);
      if (soundOn) playSoldSound();
      setTimeout(() => setOverlay(null), 5000);
    };
    const onUnsold = (outcome) => {
      setOverlay(outcome);
      if (soundOn) playUnsoldSound();
      setTimeout(() => setOverlay(null), 4000);
    };
    const onReconnect = () => {
      socket.emit('auction:join', {});
      fetchState();
    };

    socket.on('auction:state', onState);
    socket.on('auction:bid', onBid);
    socket.on('auction:sold', onSold);
    socket.on('auction:unsold', onUnsold);
    socket.on('connect', onReconnect);

    return () => {
      socket.off('auction:state', onState);
      socket.off('auction:bid', onBid);
      socket.off('auction:sold', onSold);
      socket.off('auction:unsold', onUnsold);
      socket.off('connect', onReconnect);
    };
  }, [socket, soundOn, fetchState]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const state = snapshot?.state;
  const tournament = snapshot?.tournament;
  const player = state?.currentPlayerId || null;
  const leader = state?.highestBidderTeamId || null;
  const secondsLeft = useAuctionTimer(
    state?.timerEndsAt,
    state?.status,
    state?.remainingMsOnPause,
    snapshot?.serverTime
  );
  const pct = tournament?.bidTimerSeconds
    ? Math.min(100, (secondsLeft / tournament.bidTimerSeconds) * 100)
    : 0;
  const urgent = secondsLeft <= 5 && state?.status === 'live';

  return (
    <div className="min-h-screen bg-[#070A12] text-white flex flex-col relative overflow-hidden">
      {/* Arena background grid & team-colored spotlight */}
      <div className="absolute inset-0 bg-stadium-grid opacity-70 pointer-events-none" />
      <div
        className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[900px] h-[600px] rounded-full blur-[140px] opacity-25 transition-colors duration-700 pointer-events-none"
        style={{ backgroundColor: leader?.color || '#f59e0b' }}
      />

      {/* Minimal Broadcast Header */}
      <header className="relative z-10 px-6 sm:px-10 py-5 flex items-center justify-between border-b border-white/10 bg-[#070A12]/60 backdrop-blur-md">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 flex items-center justify-center shadow-glow">
            <Gavel className="w-6 h-6" />
          </div>
          <div>
            <p className="font-display font-extrabold text-xl sm:text-2xl leading-none tracking-tight">
              {tournament?.name || 'Live Player Auction'}
            </p>
            <p className="text-[11px] font-bold tracking-[0.2em] uppercase mt-1.5 flex items-center gap-2 text-slate-400">
              <span
                className={`w-2 h-2 rounded-full ${
                  connected ? 'bg-emerald-400 animate-pulse-soft' : 'bg-rose-500'
                }`}
              />
              {connected ? 'Live Arena Broadcast' : 'Reconnecting...'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setSoundOn((s) => !s)}
            className="p-2.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-slate-200 border border-white/10 transition"
            title="Toggle sound"
          >
            {soundOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>
          <button
            onClick={toggleFullscreen}
            className="p-2.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-slate-200 border border-white/10 transition"
            title="Fullscreen"
          >
            <Maximize className="w-5 h-5" />
          </button>
          <Link
            to="/auction"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-sm font-bold border border-white/10 transition"
          >
            <ArrowLeft className="w-4 h-4" /> Exit
          </Link>
        </div>
      </header>

      {/* Main Arena Stage */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center p-6 sm:p-10">
        {player ? (
          <div className="w-full max-w-6xl space-y-10">
            <div className="grid md:grid-cols-12 gap-10 items-center">
              {/* Massive Player Portrait */}
              <div className="md:col-span-5 flex justify-center">
                <div className="relative">
                  <Avatar
                    src={player.photo}
                    name={player.name}
                    size="2xl"
                    className="!w-64 !h-64 sm:!w-80 sm:!h-80 lg:!w-[340px] lg:!h-[340px] !rounded-[32px] !border-4 !border-amber-400/50 shadow-2xl"
                  />
                  <span className="absolute -bottom-4 left-1/2 -translate-x-1/2 px-6 py-1.5 rounded-full bg-amber-400 text-slate-950 font-black text-sm uppercase tracking-[0.18em] shadow-glow">
                    Category {player.category}
                  </span>
                </div>
              </div>

              {/* Name, Current Bid & Leading Team */}
              <div className="md:col-span-7 text-center md:text-left space-y-6">
                <div className="flex flex-wrap justify-center md:justify-start gap-2.5">
                  <span className="px-4 py-1.5 rounded-full bg-white/10 border border-white/15 text-white font-bold text-sm">
                    {player.role}
                  </span>
                  <span className="px-4 py-1.5 rounded-full bg-white/[0.06] border border-white/10 text-slate-300 font-medium text-sm">
                    {player.area} • Age {player.age}
                  </span>
                </div>

                <h1 className="text-4xl sm:text-6xl lg:text-7xl font-black tracking-tight leading-[1.02]">
                  {player.name}
                </h1>

                <div className="flex flex-wrap justify-center md:justify-start gap-8 pt-2">
                  <div>
                    <p className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold">
                      Base Price
                    </p>
                    <p className="text-2xl sm:text-3xl font-mono font-bold text-slate-300 tabular-nums mt-1">
                      {formatMoney(player.basePrice)}
                    </p>
                  </div>
                  <div className="pl-0 md:pl-8 md:border-l border-white/15">
                    <p className="text-xs uppercase tracking-[0.18em] text-amber-400 font-extrabold flex items-center justify-center md:justify-start gap-1.5">
                      <Flame className="w-4 h-4" /> Current Bid
                    </p>
                    <p className="text-5xl sm:text-7xl font-mono font-black text-amber-400 tabular-nums mt-1">
                      {formatMoney(state.currentBid)}
                    </p>
                  </div>
                </div>

                <div className="pt-2">
                  <p className="text-xs uppercase tracking-[0.18em] text-slate-400 font-bold mb-2.5">
                    Leading Team
                  </p>
                  {leader ? (
                    <div
                      className="inline-flex items-center gap-4 px-6 py-4 rounded-2xl border-2 backdrop-blur-md"
                      style={{
                        borderColor: leader.color || '#f59e0b',
                        backgroundColor: `${leader.color || '#f59e0b'}22`,
                      }}
                    >
                      <Avatar
                        src={leader.logo}
                        name={leader.shortName}
                        size="md"
                        color={leader.color || '#f59e0b'}
                      />
                      <span className="text-2xl sm:text-4xl font-black tracking-tight">
                        {leader.name}
                      </span>
                    </div>
                  ) : (
                    <p className="text-xl text-slate-500 font-semibold">
                      Waiting for opening bid...
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Huge Arena Countdown */}
            <div className="space-y-3">
              <div className="flex justify-between items-end">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400 font-extrabold">
                  {state.status === 'paused' ? 'Auction Paused' : 'Time Remaining'}
                </span>
                <span
                  className={`text-4xl sm:text-5xl font-mono font-black tabular-nums ${
                    urgent ? 'text-rose-500 animate-pulse' : 'text-white'
                  }`}
                >
                  {state.status === 'paused' ? 'PAUSED' : `${secondsLeft}s`}
                </span>
              </div>
              <div className="h-4 bg-white/10 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    urgent
                      ? 'bg-gradient-to-r from-rose-500 to-red-500'
                      : 'bg-gradient-to-r from-amber-300 to-amber-500'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center space-y-5 max-w-2xl">
            <div className="w-24 h-24 rounded-3xl bg-white/[0.06] border border-white/10 flex items-center justify-center mx-auto">
              <Gavel className="w-12 h-12 text-amber-400" />
            </div>
            <h1 className="text-4xl sm:text-6xl font-black tracking-tight">
              {tournament?.name || 'Tournament Auction'}
            </h1>
            <p className="text-lg sm:text-xl text-slate-400">
              {state?.lastOutcome
                ? `Last Lot: ${state.lastOutcome.playerName} — ${state.lastOutcome.result.toUpperCase()}${
                    state.lastOutcome.result === 'sold'
                      ? ` to ${state.lastOutcome.teamName} (${formatMoney(state.lastOutcome.amount)})`
                      : ''
                  }`
                : 'Waiting for the next player to enter the arena...'}
            </p>
          </div>
        )}

        {/* SOLD / UNSOLD Full-Screen Stamp */}
        {overlay && (
          <div className="fixed inset-0 z-50 bg-[#070A12]/92 backdrop-blur-lg flex flex-col items-center justify-center p-6 text-center">
            <div
              className={`px-14 py-7 rounded-3xl border-8 animate-sold-pop ${
                overlay.result === 'sold'
                  ? 'border-emerald-400 text-emerald-400 bg-emerald-950/60 shadow-2xl'
                  : 'border-rose-500 text-rose-500 bg-rose-950/60 shadow-2xl'
              }`}
            >
              <p className="text-6xl sm:text-8xl font-black tracking-[0.14em]">
                {overlay.result === 'sold' ? 'SOLD!' : 'UNSOLD'}
              </p>
            </div>
            <p className="text-4xl sm:text-6xl font-black mt-8 text-white">
              {overlay.playerName}
            </p>
            {overlay.result === 'sold' && (
              <div className="mt-4 flex flex-col items-center gap-2">
                <p className="text-2xl sm:text-3xl font-bold text-amber-400">
                  {overlay.teamName}
                </p>
                <p className="text-4xl sm:text-5xl font-mono font-black text-emerald-400 tabular-nums">
                  {formatMoney(overlay.amount)}
                </p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
