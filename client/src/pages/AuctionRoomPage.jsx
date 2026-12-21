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

  // Socket room subscription + reconnect sync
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

    const handleBidPlaced = () => {
      if (soundOn) playBidSound();
    };

    const handleSold = (payload) => {
      setBannerOutcome(payload?.outcome || { type: 'sold', ...payload });
      if (soundOn) playSoldSound();
      setTimeout(() => setBannerOutcome(null), 4000);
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

  return (
    <div className="space-y-5 pb-24 lg:pb-6">
      {/* Top Broadcast Header */}
      <div className="bg-[#0B0F19] text-white rounded-2xl px-4 sm:px-5 py-3.5 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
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
            <Eye className="w-3.5 h-3.5" /> Watch Link
          </Link>

          <Link
            to="/display"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold transition"
          >
            <Monitor className="w-3.5 h-3.5" /> Projector
          </Link>
        </div>
      </div>

      {/* SOLD / UNSOLD Outcome Banner */}
      {bannerOutcome && (
        <div
          className={`rounded-2xl p-5 text-center text-white border shadow-lg ${
            bannerOutcome.type === 'sold'
              ? 'bg-emerald-900/90 border-emerald-500'
              : 'bg-rose-900/90 border-rose-500'
          }`}
        >
          <p className="text-xs font-extrabold uppercase tracking-widest opacity-80">
            {bannerOutcome.type === 'sold' ? 'HAMMER DOWN — SOLD!' : 'UNSOLD'}
          </p>
          <p className="text-2xl font-black mt-1">
            {bannerOutcome.playerName || bannerOutcome.player?.name}
            {bannerOutcome.type === 'sold' && (
              <>
                {' '}
                → {bannerOutcome.teamName || bannerOutcome.team?.name} (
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
                {formatMoney(state.slideshowPlayer.basePrice || 2000)}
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
                  to="/team"
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm"
                >
                  View Team Cards & Results
                </Link>
              </div>
            </div>
          ) : player ? (
            <div className="bg-[#0B0F19] text-white border border-slate-800 rounded-2xl p-6 space-y-6 shadow-lg">
              {/* Timer Progress Bar */}
              <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    urgent ? 'bg-rose-500' : 'bg-amber-400'
                  }`}
                  style={{ width: `${timerPct}%` }}
                />
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-6">
                <Avatar src={player.photo} name={player.name} size="xl" />
                <div className="flex-1 text-center sm:text-left space-y-2">
                  <span
                    className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${
                      ROLE_BADGE_CLASSES[player.role] || 'bg-slate-800 text-slate-200'
                    }`}
                  >
                    {player.role}
                  </span>
                  <h2 className="text-3xl font-black tracking-tight">{player.name}</h2>
                  <p className="text-sm text-slate-400">
                    Age: <strong className="text-slate-200">{player.age}</strong> · Category:{' '}
                    <strong className="text-amber-400">{player.category}</strong> · Base:{' '}
                    <strong className="text-slate-200">{formatMoney(player.basePrice || 2000)}</strong>
                  </p>
                </div>

                <div
                  className={`px-5 py-4 rounded-2xl border text-center min-w-[110px] ${
                    urgent
                      ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                      : 'bg-slate-900 border-slate-700 text-amber-400'
                  }`}
                >
                  <Timer className="w-5 h-5 mx-auto mb-1" />
                  <div className="text-3xl font-black font-mono">{secondsLeft}s</div>
                </div>
              </div>

              {/* Current Bid & Leading Team */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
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
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: leader.color || '#f59e0b' }}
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

              {/* Captain Big Bid Button */}
              {isCaptain && myTeam && (
                <div className="space-y-2">
                  <button
                    onClick={handlePlaceBid}
                    disabled={busy || !canBid}
                    className={`w-full py-4 px-6 rounded-2xl font-black text-lg flex items-center justify-center gap-3 transition shadow-lg ${
                      canBid
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 active:scale-[0.99]'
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

        {/* Teams Purse & Squad Sidebar */}
        <aside className="lg:col-span-4 bg-[#0B0F19] text-white border border-slate-800 rounded-2xl p-5 space-y-3 h-fit">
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
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: t.color || '#f59e0b' }}
                      />
                      <p className="font-bold text-sm truncate">
                        {t.name} {isMe ? '(You)' : ''}
                      </p>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
                      <Users className="w-3 h-3" /> {t.playersBought}/{tournament.maxSquadSize}
                    </p>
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
        </aside>
      </div>
    </div>
  );
}
