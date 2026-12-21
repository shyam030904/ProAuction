const {
  supabase,
  mapTeam,
  mapPlayer,
  mapBid,
  mapAuctionState,
  throwIfError,
} = require('../config/supabase');
const { getActiveTournament } = require('../utils/tournament');
const { getNextValidBid, getMaxAllowedBid, validateBid } = require('../utils/bidding');
const { AppError } = require('../utils/errors');

/**
 * Simple in-process async mutex keyed by tournamentId.
 * Guarantees that simultaneous bids, undo, sold, or timer auto-close
 * execute strictly sequentially for a given tournament — preventing race conditions.
 */
const locks = new Map();

async function withAuctionLock(key, fn) {
  const k = String(key);
  const previous = locks.get(k) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  locks.set(k, previous.then(() => next));

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(k) === next) {
      locks.delete(k);
    }
  }
}

let ioRef = null;
const activeTimers = new Map(); // tournamentId -> NodeJS.Timeout

function setIO(io) {
  ioRef = io;
}

function clearAuctionTimer(tournamentId) {
  const key = String(tournamentId);
  const existing = activeTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    activeTimers.delete(key);
  }
}

function scheduleAutoFinalize(tournamentId, timerEndsAt) {
  clearAuctionTimer(tournamentId);
  if (!timerEndsAt) return;

  const delay = Math.max(0, new Date(timerEndsAt).getTime() - Date.now());
  const key = String(tournamentId);

  const handle = setTimeout(async () => {
    activeTimers.delete(key);
    try {
      await autoFinalizeIfExpired(tournamentId);
    } catch (err) {
      console.error('[Auction AutoFinalize Error]', err.message);
    }
  }, delay + 50); // +50ms grace buffer

  activeTimers.set(key, handle);
}

async function ensureAuctionState(tournamentId) {
  const { data: existing, error: findErr } = await supabase
    .from('auction_states')
    .select('*')
    .eq('tournament_id', tournamentId)
    .maybeSingle();
  throwIfError(findErr);
  if (existing) return existing;

  const { data: created, error: createErr } = await supabase
    .from('auction_states')
    .insert({ tournament_id: tournamentId, status: 'idle' })
    .select('*')
    .single();
  throwIfError(createErr);
  return created;
}

/**
 * Builds the complete, authoritative auction snapshot sent to all clients.
 */
async function getAuctionSnapshot(tournamentId = null) {
  const tournament = await getActiveTournament(tournamentId);
  const state = await ensureAuctionState(tournament._id);

  const [populatedRes, teamsRes, recentBidsRes, playerStatusesRes] = await Promise.all([
    supabase
      .from('auction_states')
      .select(
        '*, current_player:players(*), highest_bidder_team:teams(id, name, short_name, logo, color, remaining_purse, players_bought)'
      )
      .eq('id', state.id)
      .single(),
    supabase
      .from('teams')
      .select('*')
      .eq('tournament_id', tournament._id)
      .order('name', { ascending: true }),
    state.current_player_id
      ? supabase
          .from('bids')
          .select('*, team:teams(id, name, short_name, logo, color)')
          .eq('player_id', state.current_player_id)
          .order('timestamp', { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [], error: null }),
    supabase.from('players').select('status').eq('tournament_id', tournament._id),
  ]);

  throwIfError(populatedRes.error);
  throwIfError(teamsRes.error);
  throwIfError(recentBidsRes.error);
  throwIfError(playerStatusesRes.error);

  const populatedState = mapAuctionState(populatedRes.data);
  const teams = (teamsRes.data || []).map(mapTeam);
  const recentBids = (recentBidsRes.data || []).map(mapBid);

  const counts = { registered: 0, approved: 0, 'in-auction': 0, sold: 0, unsold: 0 };
  for (const row of playerStatusesRes.data || []) {
    if (counts[row.status] !== undefined) counts[row.status] += 1;
  }

  const hasBids = Boolean(populatedState.highestBidderTeamId);
  const currentPlayer = populatedState.currentPlayerId || null;
  const nextValidBid = currentPlayer
    ? getNextValidBid(
        populatedState.currentBid,
        currentPlayer.basePrice,
        hasBids,
        tournament.incrementSlabs
      )
    : 0;

  // Enrich teams with maxAllowedBid so owner phones show exact bidding headroom
  const enrichedTeams = teams.map((t) => ({
    ...t,
    maxAllowedBid: getMaxAllowedBid(t, tournament),
  }));

  return {
    serverTime: new Date().toISOString(),
    tournament,
    state: {
      ...populatedState,
      hasBids,
      nextValidBid,
    },
    teams: enrichedTeams,
    recentBids,
    counts,
  };
}

async function emitSnapshot(tournamentId, extraEvent = null, extraPayload = null) {
  if (!ioRef) return null;
  const snapshot = await getAuctionSnapshot(tournamentId);
  const room = `tournament:${String(tournamentId)}`;
  ioRef.to(room).emit('auction:state', snapshot);
  if (extraEvent) {
    ioRef.to(room).emit(extraEvent, extraPayload || snapshot);
  }
  return snapshot;
}

async function autoFinalizeIfExpired(tournamentId) {
  return withAuctionLock(tournamentId, async () => {
    const { data: state, error } = await supabase
      .from('auction_states')
      .select('*')
      .eq('tournament_id', tournamentId)
      .maybeSingle();
    throwIfError(error);
    if (!state || state.status !== 'live' || !state.current_player_id || !state.timer_ends_at) {
      return null;
    }

    if (new Date(state.timer_ends_at).getTime() > Date.now() + 20) {
      scheduleAutoFinalize(tournamentId, state.timer_ends_at);
      return null;
    }

    if (state.highest_bidder_team_id) {
      return finalizeSoldInternal(tournamentId, state);
    }
    return finalizeUnsoldInternal(tournamentId, state);
  });
}

async function finalizeSoldInternal(tournamentId, state) {
  clearAuctionTimer(tournamentId);

  const [{ data: playerRow, error: pErr }, { data: teamRow, error: tErr }] = await Promise.all([
    supabase.from('players').select('*').eq('id', state.current_player_id).maybeSingle(),
    supabase.from('teams').select('*').eq('id', state.highest_bidder_team_id).maybeSingle(),
  ]);
  throwIfError(pErr);
  throwIfError(tErr);

  if (!playerRow || !teamRow) {
    throw new AppError('Cannot finalize sale: missing active player or highest bidder team', 400);
  }

  const finalPrice = Number(state.current_bid);
  const currentPurse = Number(teamRow.remaining_purse);
  if (currentPurse < finalPrice) {
    throw new AppError(`${teamRow.name} does not have enough remaining purse`, 400);
  }

  // Atomic conditional team purse deduction & squad count increment
  const { data: updatedTeamRow, error: updTeamErr } = await supabase
    .from('teams')
    .update({
      remaining_purse: currentPurse - finalPrice,
      players_bought: Number(teamRow.players_bought || 0) + 1,
    })
    .eq('id', teamRow.id)
    .gte('remaining_purse', finalPrice)
    .select('*')
    .maybeSingle();
  throwIfError(updTeamErr);
  if (!updatedTeamRow) {
    throw new AppError('Failed to deduct team purse (insufficient funds)', 409);
  }

  const nowIso = new Date().toISOString();
  const { error: updPlayerErr } = await supabase
    .from('players')
    .update({
      status: 'sold',
      sold_price: finalPrice,
      sold_to_team_id: updatedTeamRow.id,
      sold_at: nowIso,
    })
    .eq('id', playerRow.id);
  throwIfError(updPlayerErr);

  const lastOutcome = {
    result: 'sold',
    playerName: playerRow.name,
    playerPhoto: playerRow.photo,
    playerRole: playerRow.role,
    teamName: updatedTeamRow.name,
    teamShortName: updatedTeamRow.short_name,
    teamLogo: updatedTeamRow.logo,
    teamColor: updatedTeamRow.color,
    amount: finalPrice,
    at: nowIso,
  };

  const { error: updStateErr } = await supabase
    .from('auction_states')
    .update({
      last_outcome: lastOutcome,
      current_player_id: null,
      current_bid: 0,
      highest_bidder_team_id: null,
      timer_ends_at: null,
      remaining_ms_on_pause: null,
      version: Number(state.version || 0) + 1,
    })
    .eq('id', state.id);
  throwIfError(updStateErr);

  return emitSnapshot(tournamentId, 'auction:sold', lastOutcome);
}

async function finalizeUnsoldInternal(tournamentId, state) {
  clearAuctionTimer(tournamentId);
  const { data: playerRow, error: pErr } = await supabase
    .from('players')
    .select('*')
    .eq('id', state.current_player_id)
    .maybeSingle();
  throwIfError(pErr);
  if (!playerRow) throw new AppError('No active player to mark unsold', 400);

  const { error: updPlayerErr } = await supabase
    .from('players')
    .update({
      status: 'unsold',
      sold_price: null,
      sold_to_team_id: null,
      sold_at: null,
    })
    .eq('id', playerRow.id);
  throwIfError(updPlayerErr);

  const lastOutcome = {
    result: 'unsold',
    playerName: playerRow.name,
    playerPhoto: playerRow.photo,
    playerRole: playerRow.role,
    teamName: null,
    teamShortName: null,
    teamLogo: null,
    teamColor: null,
    amount: 0,
    at: new Date().toISOString(),
  };

  const { error: updStateErr } = await supabase
    .from('auction_states')
    .update({
      last_outcome: lastOutcome,
      current_player_id: null,
      current_bid: 0,
      highest_bidder_team_id: null,
      timer_ends_at: null,
      remaining_ms_on_pause: null,
      version: Number(state.version || 0) + 1,
    })
    .eq('id', state.id);
  throwIfError(updStateErr);

  return emitSnapshot(tournamentId, 'auction:unsold', lastOutcome);
}

// ---------------- PUBLIC ENGINE ACTIONS ----------------

async function startAuction(tournamentId) {
  const tournament = await getActiveTournament(tournamentId);
  return withAuctionLock(tournament._id, async () => {
    const state = await ensureAuctionState(tournament._id);
    if (state.status === 'idle' || state.status === 'completed') {
      const nextTimer = state.current_player_id
        ? new Date(Date.now() + tournament.bidTimerSeconds * 1000).toISOString()
        : null;
      const { error } = await supabase
        .from('auction_states')
        .update({
          status: 'live',
          timer_ends_at: nextTimer,
          version: Number(state.version || 0) + 1,
        })
        .eq('id', state.id);
      throwIfError(error);
      if (nextTimer) scheduleAutoFinalize(tournament._id, nextTimer);
    } else if (state.status === 'paused') {
      const ms = state.remaining_ms_on_pause || tournament.bidTimerSeconds * 1000;
      const nextTimer = state.current_player_id
        ? new Date(Date.now() + ms).toISOString()
        : null;
      const { error } = await supabase
        .from('auction_states')
        .update({
          status: 'live',
          timer_ends_at: nextTimer,
          remaining_ms_on_pause: null,
          version: Number(state.version || 0) + 1,
        })
        .eq('id', state.id);
      throwIfError(error);
      if (nextTimer) scheduleAutoFinalize(tournament._id, nextTimer);
    }
    return emitSnapshot(tournament._id);
  });
}

async function pickNextPlayer({ tournamentId, mode = 'random', category = null, playerId = null }) {
  const tournament = await getActiveTournament(tournamentId);
  return withAuctionLock(tournament._id, async () => {
    const state = await ensureAuctionState(tournament._id);

    // If a player is currently in-auction without being resolved, return them to approved queue
    if (state.current_player_id) {
      const { data: prevPlayer } = await supabase
        .from('players')
        .select('id, status')
        .eq('id', state.current_player_id)
        .maybeSingle();
      if (prevPlayer && prevPlayer.status === 'in-auction') {
        await supabase
          .from('players')
          .update({ status: 'approved' })
          .eq('id', prevPlayer.id);
      }
    }

    let nextPlayerRow = null;
    if (mode === 'manual' && playerId) {
      const { data, error } = await supabase
        .from('players')
        .select('*')
        .eq('id', playerId)
        .eq('tournament_id', tournament._id)
        .in('status', ['approved', 'unsold'])
        .maybeSingle();
      throwIfError(error);
      nextPlayerRow = data;
    } else if (mode === 'category' && category) {
      const { data: pool, error } = await supabase
        .from('players')
        .select('*')
        .eq('tournament_id', tournament._id)
        .eq('status', 'approved')
        .eq('category', String(category).toUpperCase());
      throwIfError(error);
      if (pool && pool.length) nextPlayerRow = pool[Math.floor(Math.random() * pool.length)];
    } else {
      const { data: pool, error } = await supabase
        .from('players')
        .select('*')
        .eq('tournament_id', tournament._id)
        .eq('status', 'approved');
      throwIfError(error);
      if (pool && pool.length) nextPlayerRow = pool[Math.floor(Math.random() * pool.length)];
    }

    if (!nextPlayerRow) {
      throw new AppError('No eligible approved players available for this selection', 404);
    }

    const { data: updatedPlayerRow, error: updPErr } = await supabase
      .from('players')
      .update({ status: 'in-auction' })
      .eq('id', nextPlayerRow.id)
      .select('*')
      .single();
    throwIfError(updPErr);

    const timerEndsAt = new Date(Date.now() + tournament.bidTimerSeconds * 1000).toISOString();
    const { error: updSErr } = await supabase
      .from('auction_states')
      .update({
        current_player_id: updatedPlayerRow.id,
        current_bid: Number(updatedPlayerRow.base_price) > 0 ? Number(updatedPlayerRow.base_price) : 2000,
        highest_bidder_team_id: null,
        status: 'live',
        timer_ends_at: timerEndsAt,
        remaining_ms_on_pause: null,
        version: Number(state.version || 0) + 1,
      })
      .eq('id', state.id);
    throwIfError(updSErr);

    scheduleAutoFinalize(tournament._id, timerEndsAt);
    return emitSnapshot(tournament._id, 'auction:player-picked', {
      player: mapPlayer(updatedPlayerRow),
    });
  });
}

async function placeBid({ tournamentId, teamId, userId, amount }) {
  const tournament = await getActiveTournament(tournamentId);
  return withAuctionLock(tournament._id, async () => {
    const state = await ensureAuctionState(tournament._id);
    if (state.status !== 'live') {
      throw new AppError('Auction is not live right now', 400);
    }
    if (!state.current_player_id) {
      throw new AppError('No player is currently on the block', 400);
    }

    const [{ data: playerRow, error: pErr }, { data: teamRow, error: tErr }] = await Promise.all([
      supabase.from('players').select('*').eq('id', state.current_player_id).maybeSingle(),
      supabase
        .from('teams')
        .select('*')
        .eq('id', teamId)
        .eq('tournament_id', tournament._id)
        .maybeSingle(),
    ]);
    throwIfError(pErr);
    throwIfError(tErr);

    const player = mapPlayer(playerRow);
    const team = mapTeam(teamRow);

    if (!player || player.status !== 'in-auction') {
      throw new AppError('Active player is no longer in auction', 400);
    }
    if (!team) {
      throw new AppError('Team not found for this tournament', 404);
    }

    const hasBids = Boolean(state.highest_bidder_team_id);
    const check = validateBid({
      team,
      tournament,
      player,
      currentBid: Number(state.current_bid),
      hasBids,
      highestBidderTeamId: state.highest_bidder_team_id,
      bidAmount: amount,
    });

    if (!check.ok) {
      throw new AppError(check.reason, 400);
    }

    const numericBid = Number(amount);
    const isUuidUser = userId && !String(userId).startsWith('captain:');
    const { data: bidRow, error: bidErr } = await supabase
      .from('bids')
      .insert({
        tournament_id: tournament._id,
        player_id: player._id,
        team_id: team._id,
        user_id: isUuidUser ? userId : null,
        amount: numericBid,
        timestamp: new Date().toISOString(),
      })
      .select('*')
      .single();
    throwIfError(bidErr);

    const newTimerEndsAt = new Date(Date.now() + tournament.bidTimerSeconds * 1000).toISOString();
    const { data: updated, error: updErr } = await supabase
      .from('auction_states')
      .update({
        current_bid: numericBid,
        highest_bidder_team_id: team._id,
        timer_ends_at: newTimerEndsAt,
        remaining_ms_on_pause: null,
        version: Number(state.version || 0) + 1,
      })
      .eq('id', state.id)
      .eq('version', state.version)
      .select('*')
      .maybeSingle();
    throwIfError(updErr);

    if (!updated) {
      throw new AppError('Concurrent bid conflict. Please try again.', 409);
    }

    scheduleAutoFinalize(tournament._id, newTimerEndsAt);
    return emitSnapshot(tournament._id, 'auction:bid', {
      bid: mapBid(bidRow),
      team: { _id: team._id, name: team.name, shortName: team.shortName, color: team.color },
      amount: numericBid,
    });
  });
}

async function undoLastBid(tournamentId) {
  const tournament = await getActiveTournament(tournamentId);
  return withAuctionLock(tournament._id, async () => {
    const state = await ensureAuctionState(tournament._id);
    if (!state.current_player_id) {
      throw new AppError('No active player to undo bids for', 400);
    }

    const [{ data: playerRow, error: pErr }, { data: lastBid, error: bErr }] = await Promise.all([
      supabase.from('players').select('id, base_price').eq('id', state.current_player_id).maybeSingle(),
      supabase
        .from('bids')
        .select('*')
        .eq('player_id', state.current_player_id)
        .order('timestamp', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    throwIfError(pErr);
    throwIfError(bErr);

    if (!lastBid) {
      throw new AppError('No bids to undo for the current player', 400);
    }

    const { error: delErr } = await supabase.from('bids').delete().eq('id', lastBid.id);
    throwIfError(delErr);

    const { data: prevBid, error: prevErr } = await supabase
      .from('bids')
      .select('*')
      .eq('player_id', state.current_player_id)
      .order('timestamp', { ascending: false })
      .limit(1)
      .maybeSingle();
    throwIfError(prevErr);

    const stateUpdates = {
      current_bid: prevBid ? Number(prevBid.amount) : playerRow ? Number(playerRow.base_price) : 0,
      highest_bidder_team_id: prevBid ? prevBid.team_id : null,
      version: Number(state.version || 0) + 1,
    };

    if (state.status === 'live') {
      const nextTimer = new Date(Date.now() + tournament.bidTimerSeconds * 1000).toISOString();
      stateUpdates.timer_ends_at = nextTimer;
      scheduleAutoFinalize(tournament._id, nextTimer);
    }

    const { error: updErr } = await supabase
      .from('auction_states')
      .update(stateUpdates)
      .eq('id', state.id);
    throwIfError(updErr);

    return emitSnapshot(tournament._id);
  });
}

async function markSold(tournamentId) {
  const tournament = await getActiveTournament(tournamentId);
  return withAuctionLock(tournament._id, async () => {
    const state = await ensureAuctionState(tournament._id);
    if (!state.current_player_id) throw new AppError('No active player', 400);
    if (!state.highest_bidder_team_id) {
      throw new AppError('No bids placed yet. Use Unsold instead.', 400);
    }
    return finalizeSoldInternal(tournament._id, state);
  });
}

async function markUnsold(tournamentId) {
  const tournament = await getActiveTournament(tournamentId);
  return withAuctionLock(tournament._id, async () => {
    const state = await ensureAuctionState(tournament._id);
    if (!state.current_player_id) throw new AppError('No active player', 400);
    return finalizeUnsoldInternal(tournament._id, state);
  });
}

async function pauseAuction(tournamentId) {
  const tournament = await getActiveTournament(tournamentId);
  return withAuctionLock(tournament._id, async () => {
    const state = await ensureAuctionState(tournament._id);
    if (state.status !== 'live') throw new AppError('Auction is not currently live', 400);

    clearAuctionTimer(tournament._id);
    const remaining = state.timer_ends_at
      ? Math.max(1000, new Date(state.timer_ends_at).getTime() - Date.now())
      : tournament.bidTimerSeconds * 1000;

    const { error } = await supabase
      .from('auction_states')
      .update({
        status: 'paused',
        remaining_ms_on_pause: remaining,
        timer_ends_at: null,
        version: Number(state.version || 0) + 1,
      })
      .eq('id', state.id);
    throwIfError(error);

    return emitSnapshot(tournament._id);
  });
}

async function resumeAuction(tournamentId) {
  const tournament = await getActiveTournament(tournamentId);
  return withAuctionLock(tournament._id, async () => {
    const state = await ensureAuctionState(tournament._id);
    if (state.status !== 'paused') throw new AppError('Auction is not paused', 400);

    let nextTimer = null;
    if (state.current_player_id) {
      const remaining = state.remaining_ms_on_pause || tournament.bidTimerSeconds * 1000;
      nextTimer = new Date(Date.now() + remaining).toISOString();
      scheduleAutoFinalize(tournament._id, nextTimer);
    }

    const { error } = await supabase
      .from('auction_states')
      .update({
        status: 'live',
        timer_ends_at: nextTimer,
        remaining_ms_on_pause: null,
        version: Number(state.version || 0) + 1,
      })
      .eq('id', state.id);
    throwIfError(error);

    return emitSnapshot(tournament._id);
  });
}

async function reAuctionUnsold(tournamentId) {
  const tournament = await getActiveTournament(tournamentId);
  return withAuctionLock(tournament._id, async () => {
    const { data, error } = await supabase
      .from('players')
      .update({
        status: 'approved',
        sold_price: null,
        sold_to_team_id: null,
        sold_at: null,
      })
      .eq('tournament_id', tournament._id)
      .eq('status', 'unsold')
      .select('id');
    throwIfError(error);

    await emitSnapshot(tournament._id);
    return { movedCount: (data || []).length };
  });
}

/**
 * Registers Socket.io connection handlers.
 */
function attachSocketHandlers(io) {
  setIO(io);

  io.on('connection', (socket) => {
    socket.on('auction:join', async ({ tournamentId } = {}) => {
      try {
        const tournament = await getActiveTournament(tournamentId);
        const room = `tournament:${String(tournament._id)}`;
        socket.join(room);
        const snapshot = await getAuctionSnapshot(tournament._id);
        socket.emit('auction:state', snapshot);
      } catch (err) {
        socket.emit('auction:error', { message: err.message });
      }
    });

    socket.on('auction:request-state', async ({ tournamentId } = {}) => {
      try {
        const snapshot = await getAuctionSnapshot(tournamentId);
        socket.emit('auction:state', snapshot);
      } catch (err) {
        socket.emit('auction:error', { message: err.message });
      }
    });
  });
}

/**
 * On server boot, resume any live countdown timers so a restart doesn't freeze auctions.
 */
async function resumePendingTimers() {
  const { data: liveStates, error } = await supabase
    .from('auction_states')
    .select('tournament_id, timer_ends_at')
    .eq('status', 'live')
    .not('current_player_id', 'is', null)
    .not('timer_ends_at', 'is', null);
  throwIfError(error);

  for (const state of liveStates || []) {
    scheduleAutoFinalize(state.tournament_id, state.timer_ends_at);
  }
}

module.exports = {
  attachSocketHandlers,
  resumePendingTimers,
  getAuctionSnapshot,
  startAuction,
  pickNextPlayer,
  placeBid,
  undoLastBid,
  markSold,
  markUnsold,
  pauseAuction,
  resumeAuction,
  reAuctionUnsold,
};
