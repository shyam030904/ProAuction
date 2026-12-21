import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Timer, Users, Wallet, Wifi, WifiOff, Eye, Trophy } from 'lucide-react';
import api from '../api/client';
import { useSocket } from '../context/SocketContext';
import { useAuctionTimer } from '../hooks/useAuctionTimer';
import { formatMoney, formatTime, ROLE_BADGE_CLASSES } from '../utils/format';
import Avatar from '../components/Avatar';
import Spinner from '../components/Spinner';

export default function WatchAuctionPage() {
  const { tournamentId } = useParams();
  const { socket, connected, reconnecting } = useSocket();
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchInitial = useCallback(async () => {
    try {
      const { data } = await api.get('/auction/state', { params: { tournamentId } });
      setSnapshot(data);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load tournament auction');
    } finally {
      setLoading(false);
    }
  }, [tournamentId]);

  useEffect(() => {
    fetchInitial();
  }, [fetchInitial]);

  useEffect(() => {
    if (!socket || !tournamentId) return;

    const joinRoom = () => {
      socket.emit('join_auction', { tournamentId, mode: 'watch' });
    };

    const handleState = (data) => {
      if (String(data?.tournamentId) === String(tournamentId)) {
        setSnapshot(data);
      }
    };

    joinRoom();
    socket.on('auction:state', handleState);
    socket.on('connect', joinRoom);

    return () => {
      socket.off('auction:state', handleState);
      socket.off('connect', joinRoom);
    };
  }, [socket, tournamentId]);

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

  if (loading) return <Spinner label="Joining live watch room..." />;
  if (error || !tournament) {
    return (
      <div className="min-h-screen bg-[#0B0F19] text-white flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-3 bg-slate-900/90 border border-slate-800 rounded-2xl p-8">
          <p className="text-lg font-extrabold text-amber-400">Auction Unavailable</p>
          <p className="text-sm text-slate-300">{error || 'Tournament not found.'}</p>
          <Link to="/" className="inline-block px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm">
            Go Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F19] text-white p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Bar */}
        <header className="bg-slate-900/90 border border-slate-800 rounded-2xl px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Eye className="w-3.5 h-3.5" /> Viewer Mode · {state?.status}
            </span>
            <h1 className="text-lg sm:text-xl font-extrabold">{tournament.name}</h1>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border ${
                connected
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              }`}
            >
              {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {connected ? 'Connected' : reconnecting ? 'Reconnecting...' : 'Disconnected'}
            </span>
            <div className="hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-300">
              <span>Sold: <strong className="text-emerald-400">{counts.sold || 0}</strong></span>
              <span>Unsold: <strong className="text-rose-400">{counts.unsold || 0}</strong></span>
              <span>Queue: <strong className="text-amber-400">{state?.queueCount ?? 0}</strong></span>
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Center Stage */}
          <div className="lg:col-span-8 space-y-5">
            {state?.status === 'slideshow' && state?.slideshowPlayer ? (
              <div className="bg-slate-900 border border-amber-500/40 rounded-2xl p-8 text-center space-y-4">
                <p className="text-xs font-extrabold uppercase tracking-widest text-amber-400">
                  Player Lineup Preview ({state.slideshowIndex + 1} / {state.slideshowTotal})
                </p>
                <div className="flex justify-center">
                  <Avatar src={state.slideshowPlayer.photo} name={state.slideshowPlayer.name} size="xl" />
                </div>
                <h2 className="text-3xl font-black">{state.slideshowPlayer.name}</h2>
                <p className="text-sm text-slate-300">
                  {state.slideshowPlayer.role} · Age {state.slideshowPlayer.age} · Base {formatMoney(state.slideshowPlayer.basePrice || 2000)}
                </p>
              </div>
            ) : state?.status === 'finished' ? (
              <div className="bg-slate-900 border border-emerald-500/40 rounded-2xl p-10 text-center space-y-3">
                <Trophy className="w-12 h-12 text-amber-400 mx-auto" />
                <h2 className="text-2xl font-black">Auction Finished!</h2>
                <p className="text-sm text-slate-300">
                  Total Sold: {counts.sold || 0} · Unsold: {counts.unsold || 0}
                </p>
              </div>
            ) : player ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6">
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

                  {/* Countdown */}
                  <div
                    className={`px-5 py-4 rounded-2xl border text-center min-w-[110px] ${
                      secondsLeft <= 5 && state?.status === 'running'
                        ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                        : 'bg-slate-800/80 border-slate-700 text-amber-400'
                    }`}
                  >
                    <Timer className="w-5 h-5 mx-auto mb-1" />
                    <div className="text-3xl font-black font-mono">{secondsLeft}s</div>
                  </div>
                </div>

                {/* Current Bid & Highest Bidder */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#0B0F19] border border-slate-800 rounded-2xl p-4">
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
                      Leading Team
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
                      <p className="text-sm text-slate-500 mt-2">No bids placed yet</p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
                <p className="text-lg font-bold text-slate-200">Waiting for next player...</p>
                <p className="text-xs text-slate-400 mt-1">
                  Organizer will bring the next player onto the stage shortly.
                </p>
              </div>
            )}

            {/* Live Bid Feed */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-3">
                Live Bid History
              </h3>
              {recentBids.length === 0 ? (
                <p className="text-xs text-slate-500">Abhi tak koi bid nahi aayi hai.</p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {recentBids.map((b, idx) => (
                    <div
                      key={b.id || idx}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#0B0F19] border border-slate-800 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: b.teamId?.color || '#f59e0b' }}
                        />
                        <span className="font-bold text-white">
                          {b.teamId?.name || 'Team'}
                        </span>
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
          <aside className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 h-fit">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Wallet className="w-4 h-4" /> Teams Purse & Squad
            </h3>
            <div className="space-y-2.5">
              {teams.map((t) => (
                <div
                  key={t._id || t.id}
                  className="p-3 rounded-xl bg-[#0B0F19] border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: t.color || '#f59e0b' }}
                      />
                      <p className="font-bold text-sm truncate">{t.name}</p>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
                      <Users className="w-3 h-3" /> {t.playersBought}/{tournament.maxSquadSize}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-extrabold text-sm text-amber-400">
                      {formatMoney(t.remainingPurse)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
