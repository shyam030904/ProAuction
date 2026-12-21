import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Gavel,
  Volume2,
  VolumeX,
  Wallet,
  Users,
  Timer,
  Monitor,
  Wifi,
  WifiOff,
  Trophy,
  Eye,
  Flame,
  Zap,
  Globe,
  ArrowRight,
} from 'lucide-react';
import api, { getErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useToast } from '../context/ToastContext';
import { useAuctionTimer } from '../hooks/useAuctionTimer';
import { formatMoney, formatTime, ROLE_BADGE_CLASSES } from '../utils/format';
import { playBidSound, playSoldSound, playUnsoldSound } from '../utils/sound';
import Avatar from '../components/Avatar';
import Spinner from '../components/Spinner';
import OrganizerControls from '../components/OrganizerControls';
import TeamStrategyDrawer from '../components/TeamStrategyDrawer';

function createBidId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `bid-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function AuctionRoomPage() {
  const { tournamentId: routeTournamentId } = useParams();
  const { user } = useAuth();
  const { socket, connected, reconnecting } = useSocket();
  const toast = useToast();

  const [snapshot, setSnapshot] = useState(null);
  const [viewerRole, setViewerRole] = useState(null);
  const [myTeamId, setMyTeamId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [approvedPlayers, setApprovedPlayers] = useState([]);
  const [soldPlayers, setSoldPlayers] = useState([]);
  const [bannerOutcome, setBannerOutcome] = useState(null);
  const [bidFlash, setBidFlash] = useState(false);
  const [autoBidInput, setAutoBidInput] = useState('');

  const effectiveTournamentId = routeTournamentId || snapshot?.tournamentId || snapshot?.tournament?.id;
  const isOrganizer = viewerRole ? viewerRole === 'organizer' : user?.role === 'admin';
  const isCaptain = viewerRole ? viewerRole === 'captain' : user?.role === 'owner';

  const fetchInitialState = useCallback(async () => {
    try {
      const { data } = await api.get('/auction/state', {
        params: routeTournamentId ? { tournamentId: routeTournamentId } : {},
      });
      setSnapshot(data);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [routeTournamentId, toast]);

  const fetchOrganizerLists = useCallback(async () => {
    if (!isOrganizer || !effectiveTournamentId) return;
    try {
      const [appRes, soldRes] = await Promise.all([
        api.get('/players', { params: { tournamentId: effectiveTournamentId, status: 'approved' } }),
        api.get('/players', { params: { tournamentId: effectiveTournamentId, status: 'sold' } }),
      ]);
      setApprovedPlayers(appRes.data?.players || []);
      setSoldPlayers(soldRes.data?.players || []);
    } catch {
      // ignore non-fatal list refresh errors
    }
  }, [isOrganizer, effectiveTournamentId]);

  useEffect(() => {
    fetchInitialState();
  }, [fetchInitialState]);

  useEffect(() => {
    fetchOrganizerLists();
  }, [fetchOrganizerLists, snapshot?.counts?.approved, snapshot?.counts?.sold]);

  useEffect(() => {
    if (!socket || !effectiveTournamentId) return;

    const joinRoom = () => {
      socket.emit('join_auction', { tournamentId: effectiveTournamentId }, (res) => {
        if (res?.ok) {
          setViewerRole(res.role);
          setMyTeamId(res.myTeamId || null);
          if (res.snapshot) setSnapshot(res.snapshot);
        }
      });
    };

    const handleState = (data) => {
      if (String(data?.tournamentId) !== String(effectiveTournamentId)) return;
      if (data.viewerContext) {
        setViewerRole(data.viewerContext.role);
        setMyTeamId(data.viewerContext.myTeamId || null);
      }
      setSnapshot(data);
    };

    const handleBidPlaced = (payload) => {
      setBidFlash(true);
      setTimeout(() => setBidFlash(false), 450);
      if (payload?.extended) {
        toast.info('Last-second bid! Timer extended');
      }
      if (soundOn) playBidSound();
    };

    const handleSold = (payload) => {
      setBannerOutcome(payload?.outcome || { type: 'sold', ...payload });
      if (soundOn) playSoldSound();
      setTimeout(() => setBannerOutcome(null), 4500);
    };

    const handleUnsold = (payload) => {
      setBannerOutcome(payload?.outcome || { type: 'unsold', ...payload });
      if (soundOn) playUnsoldSound();
      setTimeout(() => setBannerOutcome(null), 3500);
    };

    const handleSlideshowTick = (tick) => {
      setSnapshot((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          state: {
            ...prev.state,
            status: 'slideshow',
            slideshowPlayer: tick.player,
            slideshowIndex: tick.index,
            slideshowTotal: tick.total,
          },
        };
      });
    };

    const handleError = (err) => {
      toast.error(err?.message || 'Auction action failed');
    };

    joinRoom();
    socket.on('auction:state', handleState);
    socket.on('auction:bid_placed', handleBidPlaced);
    socket.on('auction:player_sold', handleSold);
    socket.on('auction:player_unsold', handleUnsold);
    socket.on('auction:slideshow_tick', handleSlideshowTick);
    socket.on('auction:error', handleError);
    socket.on('connect', joinRoom);

    return () => {
      socket.off('auction:state', handleState);
      socket.off('auction:bid_placed', handleBidPlaced);
      socket.off('auction:player_sold', handleSold);
      socket.off('auction:player_unsold', handleUnsold);
      socket.off('auction:slideshow_tick', handleSlideshowTick);
      socket.off('auction:error', handleError);
      socket.off('connect', joinRoom);
    };
  }, [socket, effectiveTournamentId, soundOn, toast]);

  const state = snapshot?.state;
  const tournament = snapshot?.tournament;
  const teams = snapshot?.teams || [];
  const recentBids = snapshot?.recentBids || [];
  const counts = snapshot?.counts || {};
  const player = state?.currentPlayer || null;
  const nextPreview = state?.nextPlayerPreview || null;
  const leader = state?.highestBidderTeam || null;

  const secondsLeft = useAuctionTimer(
    state?.endsAt,
    state?.status,
    state?.remainingMs,
    snapshot?.serverTime
  );

  const effectiveTeamId = myTeamId || user?.teamId;
  const myTeam = isCaptain
    ? teams.find((t) => String(t._id || t.id) === String(effectiveTeamId))
    : null;

  const isLeading =
    myTeam && leader && String(leader._id || leader.id) === String(myTeam._id || myTeam.id);

  const nextValidBid = state?.nextValidBid || 0;
  const canBid =
    Boolean(myTeam) &&
    state?.status === 'running' &&
    Boolean(player) &&
    !isLeading &&
    Number(myTeam.playersBought) < Number(tournament?.maxSquadSize || 99) &&
    nextValidBid <= Number(myTeam.maxAllowedBid || 0);

  const bidBlockReason = (() => {
    if (!myTeam) return '';
    if (state?.status === 'paused') return 'Auction paused hai';
    if (state?.status !== 'running') return 'Auction abhi running nahi hai';
    if (!player) return 'Agle player ka intezaar...';
    if (isLeading) return 'Aap already highest bidder ho';
    if (Number(myTeam.playersBought) >= Number(tournament?.maxSquadSize || 99))
      return 'Team squad full hai';
    if (nextValidBid > Number(myTeam.remainingPurse)) return 'Purse kam hai';
    if (nextValidBid > Number(myTeam.maxAllowedBid || 0))
      return `Purse kam hai (max allowed: ${formatMoney(myTeam.maxAllowedBid)})`;
    return '';
  })();

  const emitOrganizerCommand = (eventName, payload = {}) => {
    if (!socket || !effectiveTournamentId) return;
    setBusy(true);
    socket.emit(eventName, { tournamentId: effectiveTournamentId, ...payload }, (res) => {
      setBusy(false);
      if (res && !res.ok && res.error) {
        toast.error(res.error);
      }
    });
  };

  const handlePlaceBid = () => {
    if (!socket || !effectiveTournamentId) return;
    if (!canBid) {
      if (bidBlockReason) toast.error(bidBlockReason);
      return;
    }
    setBusy(true);
    socket.emit(
      'place_bid',
      {
        tournamentId: effectiveTournamentId,
        bidId: createBidId(),
        expectedSequence: state?.sequence,
      },
      (res) => {
        setBusy(false);
        if (res && !res.ok && res.error) {
          toast.error(res.error);
        }
      }
    );
  };

  const handleSetAutoBid = () => {
    if (!socket || !effectiveTournamentId || !autoBidInput) return;
    setBusy(true);
    socket.emit(
      'auction:set_auto_bid',
      { tournamentId: effectiveTournamentId, maxAmount: Number(autoBidInput) },
      (res) => {
        setBusy(false);
        if (res?.ok) {
          toast.success(`Auto-bid set up to ${formatMoney(Number(autoBidInput))}`);
        } else if (res?.error) {
          toast.error(res.error);
        }
      }
    );
  };

  const handleCancelAutoBid = () => {
    if (!socket || !effectiveTournamentId) return;
    socket.emit('auction:cancel_auto_bid', { tournamentId: effectiveTournamentId }, (res) => {
      if (res?.ok) toast.info('Auto-bid cancelled');
    });
  };

  if (loading) return <Spinner label="Connecting to live auction room..." />;
  if (!tournament) {
    return (
      <div className="bg-[#0B0F19] text-white rounded-2xl p-12 text-center border border-slate-800">
        <p className="font-bold text-lg">No active tournament found.</p>
        <p className="text-sm text-slate-400 mt-1">Create or select a tournament first.</p>
      </div>
    );
  }

  const timerPct = tournament.bidTimerSeconds
    ? Math.min(100, (secondsLeft / tournament.bidTimerSeconds) * 100)
    : 0;
  const urgent = secondsLeft <= 5 && state?.status === 'running';

  // Leaderboard sorted by spending (totalPurse - remainingPurse)
  const leaderboardTeams = [...teams].sort(
    (a, b) =>
      Number(b.totalPurse - b.remainingPurse) - Number(a.totalPurse - a.remainingPurse)
  );

  return (
    <div className="space-y-5 pb-28 lg:pb-6">
      {/* Top Broadcast Header */}
      <div className="bg-gradient-to-r from-[#0B0F19] via-[#111827] to-[#0B0F19] text-white rounded-2xl px-4 sm:px-5 py-3.5 border border-amber-500/20 flex flex-wrap items-center justify-between gap-3 shadow-lg">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider border ${
              state?.status === 'running'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : state?.status === 'paused'
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                state?.status === 'running' ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'
              }`}
            />
            {state?.status || 'not_started'}
          </span>
          <h1 className="font-extrabold text-white truncate text-sm sm:text-base">
            {tournament.name}
          </h1>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border ${
              connected
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
            }`}
          >
            {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            {connected ? 'Connected' : reconnecting ? 'Reconnecting...' : 'Offline'}
          </span>

          <button
            onClick={() => setSoundOn((s) => !s)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
            title={soundOn ? 'Mute sound' : 'Unmute sound'}
          >
            {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <Link
            to={`/watch/${effectiveTournamentId}`}
            target="_blank"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 font-bold transition"
          >
            <Eye className="w-3.5 h-3.5" /> Watch
          </Link>

          <Link
            to="/display"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold transition"
          >
            <Monitor className="w-3.5 h-3.5" /> Projector
          </Link>
        </div>
      </div>

      {/* IPL-Style SOLD / UNSOLD Celebration Banner */}
      {bannerOutcome && (
        <div
          className={`rounded-2xl p-6 text-center text-white border-2 shadow-2xl transition-transform duration-300 scale-[1.01] ${
            bannerOutcome.type === 'sold'
              ? 'bg-gradient-to-r from-emerald-950 via-emerald-800 to-emerald-950 border-amber-400 animate-pulse'
              : 'bg-gradient-to-r from-rose-950 via-rose-900 to-rose-950 border-rose-500'
          }`}
        >
          <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-amber-300">
            {bannerOutcome.type === 'sold' ? '🔨 HAMMER DOWN — SOLD!' : 'PLAYER UNSOLD'}
          </p>
          <p className="text-2xl sm:text-3xl font-black mt-1">
            {bannerOutcome.playerName || bannerOutcome.player?.name}
            {bannerOutcome.type === 'sold' && (
              <>
                {' '}
                → <span className="text-amber-300">{bannerOutcome.teamName || bannerOutcome.team?.name}</span> (
                {formatMoney(bannerOutcome.amount)})
              </>
            )}
          </p>
        </div>
      )}

      {/* Organizer Controls */}
      {isOrganizer && (
        <OrganizerControls
          state={state}
          counts={counts}
          approvedPlayers={approvedPlayers}
          soldPlayers={soldPlayers}
          busy={busy}
          onCommand={emitOrganizerCommand}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Main Stage + Bid Action + Live Feed */}
        <div className="lg:col-span-8 space-y-5">
          {state?.status === 'slideshow' && state?.slideshowPlayer ? (
            <div className="bg-[#0B0F19] text-white border border-amber-500/40 rounded-2xl p-8 text-center space-y-4">
              <p className="text-xs font-extrabold uppercase tracking-widest text-amber-400">
                Player Showcase ({(state.slideshowIndex || 0) + 1} / {state.slideshowTotal || 1})
              </p>
              <div className="flex justify-center">
                <Avatar src={state.slideshowPlayer.photo} name={state.slideshowPlayer.name} size="xl" />
              </div>
              <h2 className="text-3xl font-black">{state.slideshowPlayer.name}</h2>
              <p className="text-sm text-slate-300">
                {state.slideshowPlayer.role} · Age {state.slideshowPlayer.age} · Base{' '}
                {formatMoney(state.slideshowPlayer.basePrice || tournament.defaultBasePrice || 2000)}
              </p>
            </div>
          ) : state?.status === 'finished' ? (
            <div className="bg-[#0B0F19] text-white border border-emerald-500/40 rounded-2xl p-10 text-center space-y-4">
              <Trophy className="w-12 h-12 text-amber-400 mx-auto" />
              <h2 className="text-2xl font-black">Auction Finished!</h2>
              <p className="text-sm text-slate-300">
                Sold: <strong className="text-emerald-400">{counts.sold || 0}</strong> · Unsold:{' '}
                <strong className="text-rose-400">{counts.unsold || 0}</strong>
              </p>
              <div className="flex justify-center gap-3 pt-2">
                <Link
                  to="/results"
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm"
                >
                  View Final Results & Reports
                </Link>
              </div>
            </div>
          ) : player ? (
            <div className="bg-gradient-to-b from-[#0F172A] to-[#0B0F19] text-white border border-amber-500/30 rounded-2xl p-6 space-y-5 shadow-2xl">
              {/* Timer Progress Bar */}
              <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    urgent ? 'bg-rose-500' : 'bg-gradient-to-r from-amber-500 to-yellow-300'
                  }`}
                  style={{ width: `${timerPct}%` }}
                />
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-6">
                <Avatar src={player.photo} name={player.name} size="xl" />
                <div className="flex-1 text-center sm:text-left space-y-2">
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    <span
                      className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${
                        ROLE_BADGE_CLASSES[player.role] || 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      {player.role}
                    </span>
                    {player.nationality && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-800 text-slate-200 border border-slate-700">
                        <Globe className="w-3 h-3 text-amber-400" />
                        {player.nationality} {player.isOverseas ? '(Overseas)' : ''}
                      </span>
                    )}
                  </div>
                  <h2 className="text-3xl font-black tracking-tight">{player.name}</h2>
                  <p className="text-sm text-slate-400">
                    Age: <strong className="text-slate-200">{player.age}</strong> · Category:{' '}
                    <strong className="text-amber-400">{player.category}</strong> · Base:{' '}
                    <strong className="text-slate-200">
                      {formatMoney(player.basePrice || tournament.defaultBasePrice || 2000)}
                    </strong>
                  </p>

                  {/* Optional Player Stats & Strengths (only render filled fields) */}
                  {(player.recentPerformance ||
                    player.strengths ||
                    player.weaknesses ||
                    player.previousAuctionPrice != null) && (
                    <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                      {player.recentPerformance && (
                        <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300">
                          Form: <strong className="text-white">{player.recentPerformance}</strong>
                        </span>
                      )}
                      {player.previousAuctionPrice != null && (
                        <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300">
                          Prev Price:{' '}
                          <strong className="text-amber-400">
                            {formatMoney(player.previousAuctionPrice)}
                          </strong>
                        </span>
                      )}
                      {player.strengths && (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-800/50 text-emerald-300">
                          + {player.strengths}
                        </span>
                      )}
                      {player.weaknesses && (
                        <span className="px-2.5 py-1 rounded-lg bg-rose-950/60 border border-rose-800/50 text-rose-300">
                          - {player.weaknesses}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div
                  className={`px-5 py-4 rounded-2xl border text-center min-w-[110px] ${
                    urgent
                      ? 'bg-rose-500/20 border-rose-500 text-rose-300 animate-pulse'
                      : 'bg-slate-900 border-slate-700 text-amber-400'
                  }`}
                >
                  <Timer className="w-5 h-5 mx-auto mb-1" />
                  <div className="text-3xl font-black font-mono">{secondsLeft}s</div>
                </div>
              </div>

              {/* Current Bid & Leading Team (with Team Logo & Color) */}
              <div
                className={`grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#0B0F19] border rounded-2xl p-4 transition-all duration-300 ${
                  bidFlash ? 'border-amber-400 ring-2 ring-amber-400/40 scale-[1.01]' : 'border-slate-800'
                }`}
              >
                <div>
                  <p className="text-xs uppercase tracking-wider text-slate-400 font-bold">
                    {state?.hasBids ? 'Current Highest Bid' : 'Opening Base Price'}
                  </p>
                  <p className="text-3xl font-black text-amber-400 font-mono mt-1">
                    {formatMoney(state?.currentBid || 0)}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wider text-slate-400 font-bold">
                    Highest Bidder
                  </p>
                  {leader ? (
                    <div className="flex items-center gap-2.5 mt-1.5">
                      <Avatar
                        src={leader.logo}
                        name={leader.shortName || leader.name}
                        size="sm"
                        color={leader.color || '#f59e0b'}
                      />
                      <span className="text-xl font-extrabold text-white truncate">
                        {leader.name}
                      </span>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500 mt-2">No bids yet</p>
                  )}
                </div>
              </div>

              {/* Captain Desktop Bid Button & Optional Auto-Bid */}
              {isCaptain && myTeam && (
                <div className="space-y-3">
                  <button
                    onClick={handlePlaceBid}
                    disabled={busy || !canBid}
                    className={`hidden lg:flex w-full py-4 px-6 rounded-2xl font-black text-lg items-center justify-center gap-3 transition shadow-lg ${
                      canBid
                        ? 'bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 active:scale-[0.99]'
                        : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                    }`}
                  >
                    <Gavel className="w-6 h-6" />
                    {canBid ? (
                      <span>
                        BID {formatMoney(nextValidBid)} ({myTeam.shortName || myTeam.name})
                      </span>
                    ) : (
                      <span>{bidBlockReason || 'Bidding Unavailable'}</span>
                    )}
                  </button>

                  {tournament.autoBidEnabled && (
                    <div className="flex flex-wrap items-center gap-2 bg-slate-900/90 border border-slate-800 rounded-xl p-3">
                      <Zap className="w-4 h-4 text-amber-400 shrink-0" />
                      <span className="text-xs font-bold text-slate-300">Auto-Bid Max:</span>
                      <input
                        type="number"
                        value={autoBidInput}
                        onChange={(e) => setAutoBidInput(e.target.value)}
                        placeholder={`Max <= ${myTeam.maxAllowedBid}`}
                        className="w-36 bg-[#0B0F19] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
                      />
                      <button
                        type="button"
                        onClick={handleSetAutoBid}
                        disabled={busy || !autoBidInput}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs disabled:opacity-40"
                      >
                        Set Auto-Bid
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelAutoBid}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-slate-400 px-1">
                    <span>
                      Remaining Purse:{' '}
                      <strong className="text-white font-mono">
                        {formatMoney(myTeam.remainingPurse)}
                      </strong>
                    </span>
                    <span>
                      Max Safe Bid:{' '}
                      <strong className="text-amber-400 font-mono">
                        {formatMoney(myTeam.maxAllowedBid)}
                      </strong>
                    </span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-[#0B0F19] text-white border border-slate-800 rounded-2xl p-12 text-center">
              <Flame className="w-10 h-10 text-amber-400 mx-auto mb-3 opacity-80" />
              <p className="text-lg font-bold">
                {state?.status === 'not_started'
                  ? 'Auction abhi start nahi hua hai'
                  : 'Stage par agle player ka intezaar hai'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {isOrganizer
                  ? 'Upar Organizer Control Panel se Start ya Next Player dabayein.'
                  : 'Organizer ke start karne par auction live ho jayega.'}
              </p>
            </div>
          )}

          {/* Next Player Preview Strip */}
          {nextPreview && (
            <div className="bg-[#0B0F19] text-white border border-slate-800 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-[10px] font-extrabold uppercase tracking-widest px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  Up Next
                </span>
                <Avatar src={nextPreview.photo} name={nextPreview.name} size="sm" />
                <div className="min-w-0">
                  <p className="font-bold text-sm truncate">{nextPreview.name}</p>
                  <p className="text-xs text-slate-400">
                    {nextPreview.role} · Cat {nextPreview.category} · Base{' '}
                    {formatMoney(nextPreview.basePrice || tournament.defaultBasePrice || 2000)}
                  </p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
            </div>
          )}

          {/* Captain Private Strategy & Dashboard */}
          {isCaptain && myTeam && (
            <TeamStrategyDrawer
              tournamentId={effectiveTournamentId}
              currentPlayer={player}
              tournament={tournament}
            />
          )}

          {/* Live Bid Feed */}
          <div className="bg-[#0B0F19] text-white border border-slate-800 rounded-2xl p-5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-3">
              Live Bid Feed
            </h3>
            {recentBids.length === 0 ? (
              <p className="text-xs text-slate-500">Abhi tak koi bid nahi aayi hai.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {recentBids.map((b, idx) => (
                  <div
                    key={b.id || idx}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: b.teamId?.color || '#f59e0b' }}
                      />
                      <span className="font-bold text-white">{b.teamId?.name || 'Team'}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-extrabold text-amber-400">
                        {formatMoney(b.amount)}
                      </span>
                      <span className="text-slate-500">{formatTime(b.timestamp)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Teams Purse, Squad & Live Leaderboard Sidebar */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="bg-[#0B0F19] text-white border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Wallet className="w-4 h-4" /> Teams Purse & Squad
            </h3>
            <div className="space-y-2.5">
              {teams.map((t) => {
                const isMe = myTeam && String(t._id || t.id) === String(myTeam._id || myTeam.id);
                return (
                  <div
                    key={t._id || t.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                      isMe
                        ? 'bg-amber-500/10 border-amber-500/50'
                        : 'bg-slate-900 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        src={t.logo}
                        name={t.shortName || t.name}
                        size="sm"
                        color={t.color || '#f59e0b'}
                      />
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate">
                          {t.name} {isMe ? '(You)' : ''}
                        </p>
                        <p className="text-[11px] text-slate-400 flex items-center gap-1">
                          <Users className="w-3 h-3" /> {t.playersBought}/{tournament.maxSquadSize}
                          {tournament.overseasLimitEnabled ? ` · OS ${t.overseasCount || 0}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-mono font-extrabold text-sm text-amber-400">
                        {formatMoney(t.remainingPurse)}
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono">
                        Max: {formatMoney(t.maxAllowedBid)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Leaderboard */}
          <div className="bg-[#0B0F19] text-white border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
              <Trophy className="w-4 h-4" /> Live Spend Leaderboard
            </h3>
            <div className="space-y-2 text-xs">
              {leaderboardTeams.map((t, idx) => {
                const spent = Math.max(0, Number(t.totalPurse) - Number(t.remainingPurse));
                return (
                  <div
                    key={t._id || t.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900 border border-slate-800"
                  >
                    <span className="font-bold text-slate-200 truncate">
                      #{idx + 1} {t.name}
                    </span>
                    <span className="font-mono font-extrabold text-amber-400">
                      {formatMoney(spent)} ({t.playersBought})
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile Sticky Thumb-Friendly Bid Button */}
      {isCaptain && myTeam && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0B0F19]/95 backdrop-blur border-t border-slate-800 p-3">
          <button
            onClick={handlePlaceBid}
            disabled={busy || !canBid}
            className={`w-full py-3.5 px-5 rounded-2xl font-black text-base flex items-center justify-center gap-2 shadow-xl ${
              canBid
                ? 'bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 active:scale-[0.98]'
                : 'bg-slate-800 text-slate-400 border border-slate-700'
            }`}
          >
            <Gavel className="w-5 h-5" />
            {canBid ? `BID ${formatMoney(nextValidBid)}` : bidBlockReason || 'Unavailable'}
          </button>
        </div>
      )}
    </div>
  );
}
