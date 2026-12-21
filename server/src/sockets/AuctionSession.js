const auctionConfig = require('../config/auctionConfig');
const {
  supabase,
  mapTournament,
  mapTeam,
  mapPlayer,
  throwIfError,
} = require('../config/supabase');
const { getNextValidBid, getMaxAllowedBid, validateBid } = require('../utils/bidding');
const { AppError } = require('../utils/errors');

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sortPlayersByCategory(players) {
  const order = auctionConfig.CATEGORY_ORDER.map((r) => r.toLowerCase());
  return [...players].sort((a, b) => {
    const ia = order.indexOf(String(a.role || '').toLowerCase());
    const ib = order.indexOf(String(b.role || '').toLowerCase());
    const ra = ia === -1 ? 999 : ia;
    const rb = ib === -1 ? 999 : ib;
    if (ra !== rb) return ra - rb;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
}

function mapNewBidRow(row) {
  if (!row) return null;
  const team = row.team ? mapTeam(row.team) : null;
  return {
    id: row.id,
    _id: row.id,
    tournamentId: row.tournament_id,
    playerId: row.player_id,
    teamId: team || row.team_id,
    userId: row.user_id || null,
    clientBidId: row.client_bid_id || null,
    sequence: Number(row.sequence || 0),
    amount: Number(row.amount),
    round: Number(row.round || 1),
    timestamp: row.created_at,
  };
}

/**
 * Isolated per-tournament auction session.
 * Owns its own serial mutex, timers, state, queue, and bid idempotency cache.
 * Emits ONLY to `io.to('auction:' + tournamentId)`.
 */
class AuctionSession {
  constructor(tournamentId, io) {
    this.tournamentId = String(tournamentId);
    this.room = `auction:${this.tournamentId}`;
    this.io = io;

    // Serial queue (mutex) to eliminate race conditions within this tournament
    this._queueTail = Promise.resolve();

    // Per-session timers (cleared on pause, finalize, end, destroy)
    this._bidTimer = null;
    this._slideshowTimer = null;

    // Authoritative session state
    this.status = 'not_started'; // not_started | slideshow | running | paused | finished
    this.orderMode = 'category'; // category | random
    this.playerQueue = []; // ordered array of player UUIDs
    this.currentPlayerId = null;
    this.currentBid = 0;
    this.highestBidderTeamId = null;
    this.timerEndsAt = null;
    this.remainingMsOnPause = null;
    this.bidSequence = 0;
    this.lastOutcome = null;

    // Idempotency cache for client bidIds on this session
    this.processedBidIds = new Set();

    // Slideshow transient state
    this.slideshowPlayers = [];
    this.slideshowIndex = 0;
    this.destroyed = false;
  }

  /**
   * Serializes all state-mutating operations for this tournament.
   * Other tournaments run completely in parallel.
   */
  enqueue(fn) {
    const run = this._queueTail.then(() => fn());
    // Keep queue alive even if one operation rejects
    this._queueTail = run.catch(() => {});
    return run;
  }

  emitToRoom(event, payload) {
    if (!this.io || this.destroyed) return;
    this.io.to(this.room).emit(event, payload);
  }

  clearBidTimer() {
    if (this._bidTimer) {
      clearTimeout(this._bidTimer);
      this._bidTimer = null;
    }
  }

  clearSlideshowTimer() {
    if (this._slideshowTimer) {
      clearTimeout(this._slideshowTimer);
      this._slideshowTimer = null;
    }
  }

  clearAllTimers() {
    this.clearBidTimer();
    this.clearSlideshowTimer();
  }

  destroy() {
    this.destroyed = true;
    this.clearAllTimers();
    this.processedBidIds.clear();
  }

  _scheduleBidTimer(timerEndsAtIso) {
    this.clearBidTimer();
    if (!timerEndsAtIso || this.destroyed) return;
    const delay = Math.max(0, new Date(timerEndsAtIso).getTime() - Date.now());
    this._bidTimer = setTimeout(() => {
      this._bidTimer = null;
      this.enqueue(() => this._autoFinalizeIfExpired()).catch((err) => {
        console.error(`[AuctionSession:${this.tournamentId}] Auto-finalize error:`, err.message);
      });
    }, delay + 50);
  }

  async _loadRowOrCreate() {
    const { data: existing, error: findErr } = await supabase
      .from('auction_state')
      .select('*')
      .eq('tournament_id', this.tournamentId)
      .maybeSingle();
    throwIfError(findErr);

    if (existing) {
      this._applyDbRow(existing);
      return existing;
    }

    const { data: created, error: createErr } = await supabase
      .from('auction_state')
      .insert({
        tournament_id: this.tournamentId,
        status: 'not_started',
        order_mode: 'category',
        player_queue: [],
      })
      .select('*')
      .single();
    throwIfError(createErr);
    this._applyDbRow(created);
    return created;
  }

  _applyDbRow(row) {
    this.status = row.status || 'not_started';
    this.orderMode = row.order_mode || 'category';
    this.playerQueue = Array.isArray(row.player_queue) ? row.player_queue : [];
    this.currentPlayerId = row.current_player_id || null;
    this.currentBid = Number(row.current_bid || 0);
    this.highestBidderTeamId = row.highest_bidder_team_id || null;
    this.timerEndsAt = row.timer_ends_at || null;
    this.remainingMsOnPause =
      row.remaining_ms_on_pause != null ? Number(row.remaining_ms_on_pause) : null;
    this.bidSequence = Number(row.bid_sequence || 0);
    this.lastOutcome = row.last_outcome || null;
  }

  async _persistState() {
    const payload = {
      tournament_id: this.tournamentId,
      status: this.status,
      order_mode: this.orderMode,
      player_queue: this.playerQueue,
      current_player_id: this.currentPlayerId,
      current_bid: this.currentBid,
      highest_bidder_team_id: this.highestBidderTeamId,
      timer_ends_at: this.timerEndsAt,
      remaining_ms_on_pause: this.remainingMsOnPause,
      bid_sequence: this.bidSequence,
      last_outcome: this.lastOutcome,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('auction_state')
      .upsert(payload, { onConflict: 'tournament_id' })
      .select('*')
      .single();
    throwIfError(error);
    return data;
  }

  async _fetchTournament() {
    const { data, error } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', this.tournamentId)
      .maybeSingle();
    throwIfError(error);
    if (!data) throw new AppError('Tournament not found', 404);
    return mapTournament(data);
  }

  async getSnapshot() {
    await this._loadRowOrCreate();
    const tournament = await this._fetchTournament();

    const [currentPlayerRes, highestTeamRes, teamsRes, recentBidsRes, playerRowsRes] =
      await Promise.all([
        this.currentPlayerId
          ? supabase.from('players').select('*').eq('id', this.currentPlayerId).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        this.highestBidderTeamId
          ? supabase
              .from('teams')
              .select('id, name, short_name, logo, color, remaining_purse, players_bought')
              .eq('id', this.highestBidderTeamId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase
          .from('teams')
          .select('*')
          .eq('tournament_id', this.tournamentId)
          .order('name', { ascending: true }),
        this.currentPlayerId
          ? supabase
              .from('auction_bids')
              .select('*, team:teams(id, name, short_name, logo, color)')
              .eq('tournament_id', this.tournamentId)
              .eq('player_id', this.currentPlayerId)
              .order('sequence', { ascending: false })
              .limit(15)
          : Promise.resolve({ data: [], error: null }),
        supabase
          .from('players')
          .select('id, status')
          .eq('tournament_id', this.tournamentId),
      ]);

    throwIfError(currentPlayerRes.error);
    throwIfError(highestTeamRes.error);
    throwIfError(teamsRes.error);
    throwIfError(recentBidsRes.error);
    throwIfError(playerRowsRes.error);

    const currentPlayer = currentPlayerRes.data ? mapPlayer(currentPlayerRes.data) : null;
    const highestBidderTeam = highestTeamRes.data ? mapTeam(highestTeamRes.data) : null;
    const teams = (teamsRes.data || []).map(mapTeam);
    const recentBids = (recentBidsRes.data || []).map(mapNewBidRow);

    const counts = { registered: 0, approved: 0, 'in-auction': 0, sold: 0, unsold: 0 };
    for (const row of playerRowsRes.data || []) {
      if (counts[row.status] !== undefined) counts[row.status] += 1;
    }

    const hasBids = Boolean(this.highestBidderTeamId);
    const effectiveBase =
      currentPlayer && Number(currentPlayer.basePrice) > 0
        ? Number(currentPlayer.basePrice)
        : auctionConfig.BASE_PRICE;

    const nextValidBid = currentPlayer
      ? getNextValidBid(this.currentBid, effectiveBase, hasBids, tournament.incrementSlabs)
      : 0;

    const enrichedTeams = teams.map((t) => ({
      ...t,
      maxAllowedBid: getMaxAllowedBid(t, tournament),
    }));

    const slideshowPlayer =
      this.status === 'slideshow' && this.slideshowPlayers[this.slideshowIndex]
        ? this.slideshowPlayers[this.slideshowIndex]
        : null;

    return {
      serverTime: new Date().toISOString(),
      tournamentId: this.tournamentId,
      tournament,
      state: {
        tournamentId: this.tournamentId,
        status: this.status,
        orderMode: this.orderMode,
        queueCount: this.playerQueue.length,
        currentPlayer,
        currentBid: this.currentBid,
        hasBids,
        highestBidderTeamId: this.highestBidderTeamId,
        highestBidderTeam,
        nextValidBid,
        endsAt: this.timerEndsAt,
        remainingMs: this.timerEndsAt
          ? Math.max(0, new Date(this.timerEndsAt).getTime() - Date.now())
          : this.remainingMsOnPause,
        sequence: this.bidSequence,
        lastOutcome: this.lastOutcome,
        slideshowPlayer,
        slideshowIndex: this.slideshowIndex,
        slideshowTotal: this.slideshowPlayers.length,
      },
      teams: enrichedTeams,
      recentBids,
      counts,
    };
  }

  async _broadcastSnapshot(extraEvent = null, extraPayload = null) {
    const snapshot = await this.getSnapshot();
    this.emitToRoom('auction:state', snapshot);
    if (extraEvent) {
      this.emitToRoom(extraEvent, extraPayload || snapshot);
    }
    return snapshot;
  }

  async restoreOnBoot() {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (this.status === 'running' && this.currentPlayerId && this.timerEndsAt) {
        if (new Date(this.timerEndsAt).getTime() <= Date.now()) {
          await this._autoFinalizeIfExpired();
        } else {
          this._scheduleBidTimer(this.timerEndsAt);
        }
      } else if (this.status === 'slideshow') {
        // Resume cleanly into running & pick next player if server restarted mid-slideshow
        this.status = 'running';
        await this._persistState();
        if (!this.currentPlayerId && this.playerQueue.length > 0) {
          await this._bringNextPlayerFromQueue();
        }
      }
    });
  }

  /**
   * Organizer: Start auction (builds player queue in chosen order, runs slideshow, then opens bidding).
   */
  async startAuction({ orderMode = 'category', skipSlideshow = false } = {}) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (this.status === 'running' || this.status === 'slideshow') {
        throw new AppError('Auction is already running', 400);
      }

      const { data: players, error } = await supabase
        .from('players')
        .select('*')
        .eq('tournament_id', this.tournamentId)
        .in('status', ['approved', 'registered', 'in-auction']);
      throwIfError(error);

      const eligible = (players || []).filter((p) => p.status !== 'sold');
      if (eligible.length === 0 && !this.currentPlayerId) {
        throw new AppError('No eligible players available to start auction', 400);
      }

      // Normalize registered -> approved so they can be auctioned
      const regIds = eligible.filter((p) => p.status === 'registered').map((p) => p.id);
      if (regIds.length > 0) {
        const { error: normErr } = await supabase
          .from('players')
          .update({ status: 'approved' })
          .in('id', regIds);
        throwIfError(normErr);
      }

      const mapped = eligible.map(mapPlayer);
      const ordered = orderMode === 'random' ? shuffleArray(mapped) : sortPlayersByCategory(mapped);

      this.orderMode = orderMode === 'random' ? 'random' : 'category';
      this.playerQueue = ordered.map((p) => p.id);
      this.lastOutcome = null;

      if (skipSlideshow || ordered.length === 0) {
        this.status = 'running';
        await this._persistState();
        if (!this.currentPlayerId && this.playerQueue.length > 0) {
          await this._bringNextPlayerFromQueue();
        }
        return this._broadcastSnapshot('auction:status_changed', {
          status: this.status,
          endsAt: this.timerEndsAt,
          remainingMs: null,
        });
      }

      // Start slideshow before first player bidding
      this.status = 'slideshow';
      this.slideshowPlayers = ordered.slice(0, auctionConfig.SLIDESHOW_MAX_CARDS);
      this.slideshowIndex = 0;
      await this._persistState();

      const snap = await this._broadcastSnapshot('auction:slideshow_tick', {
        player: this.slideshowPlayers[0],
        index: 0,
        total: this.slideshowPlayers.length,
      });

      this._scheduleNextSlideshowStep();
      return snap;
    });
  }

  _scheduleNextSlideshowStep() {
    this.clearSlideshowTimer();
    if (this.destroyed || this.status !== 'slideshow') return;

    this._slideshowTimer = setTimeout(() => {
      this._slideshowTimer = null;
      this.enqueue(async () => {
        if (this.destroyed || this.status !== 'slideshow') return;
        this.slideshowIndex += 1;

        if (this.slideshowIndex < this.slideshowPlayers.length) {
          const player = this.slideshowPlayers[this.slideshowIndex];
          this.emitToRoom('auction:slideshow_tick', {
            player,
            index: this.slideshowIndex,
            total: this.slideshowPlayers.length,
          });
          this._scheduleNextSlideshowStep();
        } else {
          this.slideshowPlayers = [];
          this.slideshowIndex = 0;
          this.status = 'running';
          await this._persistState();
          await this._bringNextPlayerFromQueue();
        }
      }).catch((err) => {
        console.error(`[AuctionSession:${this.tournamentId}] Slideshow error:`, err.message);
      });
    }, auctionConfig.SLIDESHOW_CARD_MS);
  }

  async _bringNextPlayerFromQueue(specificPlayerId = null) {
    this.clearBidTimer();
    const tournament = await this._fetchTournament();

    let nextId = specificPlayerId || null;
    if (nextId) {
      this.playerQueue = this.playerQueue.filter((id) => String(id) !== String(nextId));
    } else {
      while (this.playerQueue.length > 0) {
        const candidate = this.playerQueue.shift();
        const { data: pRow } = await supabase
          .from('players')
          .select('id, status')
          .eq('id', candidate)
          .eq('tournament_id', this.tournamentId)
          .maybeSingle();
        if (pRow && (pRow.status === 'approved' || pRow.status === 'in-auction')) {
          nextId = pRow.id;
          break;
        }
      }
    }

    if (!nextId) {
      // No more players in queue — pause on idle stage so organizer can re-auction unsold or end
      this.currentPlayerId = null;
      this.currentBid = 0;
      this.highestBidderTeamId = null;
      this.timerEndsAt = null;
      this.remainingMsOnPause = null;
      await this._persistState();
      return this._broadcastSnapshot('auction:status_changed', {
        status: this.status,
        endsAt: null,
        remainingMs: null,
      });
    }

    const { data: playerRow, error: pErr } = await supabase
      .from('players')
      .update({ status: 'in-auction' })
      .eq('id', nextId)
      .eq('tournament_id', this.tournamentId)
      .select('*')
      .single();
    throwIfError(pErr);

    const timerSec = Number(tournament.bidTimerSeconds) || auctionConfig.DEFAULT_BID_TIMER_SECONDS;
    const endsAt = new Date(Date.now() + timerSec * 1000).toISOString();
    const basePrice =
      Number(playerRow.base_price) > 0 ? Number(playerRow.base_price) : auctionConfig.BASE_PRICE;

    this.currentPlayerId = playerRow.id;
    this.currentBid = basePrice;
    this.highestBidderTeamId = null;
    this.timerEndsAt = endsAt;
    this.remainingMsOnPause = null;
    this.processedBidIds.clear();

    await this._persistState();
    this._scheduleBidTimer(endsAt);
    return this._broadcastSnapshot();
  }

  /**
   * Captain: Place a server-validated bid (idempotent via clientBidId).
   */
  async placeBid({ teamId, userId = null, clientBidId = null, expectedSequence = null }) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();

      if (this.status === 'paused') {
        throw new AppError('Auction paused hai', 400);
      }
      if (this.status !== 'running') {
        throw new AppError('Auction abhi chal nahi raha hai', 400);
      }
      if (!this.currentPlayerId) {
        throw new AppError('Abhi koi player stage par nahi hai', 400);
      }

      // Idempotency check (in-memory)
      if (clientBidId && this.processedBidIds.has(clientBidId)) {
        return this.getSnapshot();
      }

      // Optional sequence check for stale/late client clicks
      if (
        expectedSequence != null &&
        Number.isFinite(Number(expectedSequence)) &&
        Number(expectedSequence) !== this.bidSequence
      ) {
        throw new AppError('Price badal chuka hai, dubara try karein', 409);
      }

      const [tournament, playerRes, teamRes] = await Promise.all([
        this._fetchTournament(),
        supabase.from('players').select('*').eq('id', this.currentPlayerId).maybeSingle(),
        supabase
          .from('teams')
          .select('*')
          .eq('id', teamId)
          .eq('tournament_id', this.tournamentId)
          .maybeSingle(),
      ]);
      throwIfError(playerRes.error);
      throwIfError(teamRes.error);

      const player = mapPlayer(playerRes.data);
      const team = mapTeam(teamRes.data);
      if (!player || !team) {
        throw new AppError('Invalid team or player for this tournament', 400);
      }

      const hasBids = Boolean(this.highestBidderTeamId);
      const check = validateBid({
        team,
        tournament,
        player,
        currentBid: this.currentBid,
        hasBids,
        highestBidderTeamId: this.highestBidderTeamId,
        bidAmount: null, // Server-authoritative next valid bid
      });

      if (!check.ok) {
        throw new AppError(check.reason, 400);
      }

      const nextSeq = this.bidSequence + 1;
      const bidAmount = check.expectedBid;

      const { data: bidRow, error: bidErr } = await supabase
        .from('auction_bids')
        .insert({
          tournament_id: this.tournamentId,
          player_id: player.id,
          team_id: team.id,
          user_id: userId,
          client_bid_id: clientBidId || null,
          sequence: nextSeq,
          amount: bidAmount,
          round: 1,
        })
        .select('*, team:teams(id, name, short_name, logo, color)')
        .single();

      if (bidErr) {
        // Unique constraint violation on (tournament_id, client_bid_id) -> idempotent duplicate
        if (bidErr.code === '23505' && clientBidId) {
          this.processedBidIds.add(clientBidId);
          return this.getSnapshot();
        }
        throwIfError(bidErr);
      }

      if (clientBidId) {
        this.processedBidIds.add(clientBidId);
      }

      const timerSec = Number(tournament.bidTimerSeconds) || auctionConfig.DEFAULT_BID_TIMER_SECONDS;
      const newEndsAt = new Date(Date.now() + timerSec * 1000).toISOString();

      this.currentBid = bidAmount;
      this.highestBidderTeamId = team.id;
      this.timerEndsAt = newEndsAt;
      this.remainingMsOnPause = null;
      this.bidSequence = nextSeq;

      await this._persistState();
      this._scheduleBidTimer(newEndsAt);

      const mappedBid = mapNewBidRow(bidRow);
      return this._broadcastSnapshot('auction:bid_placed', {
        bid: mappedBid,
        currentBid: bidAmount,
        highestBidderTeamId: team.id,
        team: { id: team.id, name: team.name, shortName: team.shortName, color: team.color },
        endsAt: newEndsAt,
        sequence: nextSeq,
      });
    });
  }

  async _autoFinalizeIfExpired() {
    await this._loadRowOrCreate();
    if (this.status !== 'running' || !this.currentPlayerId || !this.timerEndsAt) {
      return null;
    }
    if (new Date(this.timerEndsAt).getTime() > Date.now() + 20) {
      this._scheduleBidTimer(this.timerEndsAt);
      return null;
    }
    if (this.highestBidderTeamId) {
      return this._finalizeSoldInternal();
    }
    return this._finalizeUnsoldInternal();
  }

  async _finalizeSoldInternal() {
    this.clearBidTimer();
    const playerId = this.currentPlayerId;
    const teamId = this.highestBidderTeamId;
    const amount = Number(this.currentBid);

    if (!playerId || !teamId) {
      throw new AppError('No active player or highest bidder to mark sold', 400);
    }

    // Atomic Postgres transaction: deduct purse + increment squad + mark player sold
    const { error: rpcErr } = await supabase.rpc('finalize_player_sale', {
      p_tournament_id: this.tournamentId,
      p_player_id: playerId,
      p_team_id: teamId,
      p_amount: amount,
    });
    throwIfError(rpcErr);

    const [pRes, tRes] = await Promise.all([
      supabase.from('players').select('*').eq('id', playerId).single(),
      supabase.from('teams').select('*').eq('id', teamId).single(),
    ]);
    throwIfError(pRes.error);
    throwIfError(tRes.error);

    const player = mapPlayer(pRes.data);
    const team = mapTeam(tRes.data);

    const outcome = {
      type: 'sold',
      playerId: player.id,
      playerName: player.name,
      playerPhoto: player.photo,
      teamId: team.id,
      teamName: team.name,
      teamShortName: team.shortName,
      teamColor: team.color,
      amount,
      at: new Date().toISOString(),
    };

    this.currentPlayerId = null;
    this.currentBid = 0;
    this.highestBidderTeamId = null;
    this.timerEndsAt = null;
    this.remainingMsOnPause = null;
    this.lastOutcome = outcome;

    await this._persistState();
    return this._broadcastSnapshot('auction:player_sold', { player, team, amount, outcome });
  }

  async _finalizeUnsoldInternal() {
    this.clearBidTimer();
    const playerId = this.currentPlayerId;
    if (!playerId) throw new AppError('No active player', 400);

    const { data: pRow, error } = await supabase
      .from('players')
      .update({
        status: 'unsold',
        sold_price: null,
        sold_to_team_id: null,
        sold_at: null,
      })
      .eq('id', playerId)
      .eq('tournament_id', this.tournamentId)
      .select('*')
      .single();
    throwIfError(error);

    const player = mapPlayer(pRow);
    const outcome = {
      type: 'unsold',
      playerId: player.id,
      playerName: player.name,
      playerPhoto: player.photo,
      at: new Date().toISOString(),
    };

    this.currentPlayerId = null;
    this.currentBid = 0;
    this.highestBidderTeamId = null;
    this.timerEndsAt = null;
    this.remainingMsOnPause = null;
    this.lastOutcome = outcome;

    await this._persistState();
    return this._broadcastSnapshot('auction:player_unsold', { player, outcome });
  }

  // ---- Organizer Super Power Controls ----

  async pauseAuction() {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (this.status === 'slideshow') {
        this.clearSlideshowTimer();
        this.slideshowPlayers = [];
        this.status = 'paused';
        await this._persistState();
        return this._broadcastSnapshot('auction:status_changed', { status: 'paused' });
      }
      if (this.status !== 'running') {
        throw new AppError('Auction is not currently running', 400);
      }

      this.clearBidTimer();
      const remaining = this.timerEndsAt
        ? Math.max(1000, new Date(this.timerEndsAt).getTime() - Date.now())
        : null;

      this.status = 'paused';
      this.remainingMsOnPause = remaining;
      this.timerEndsAt = null;

      await this._persistState();
      return this._broadcastSnapshot('auction:status_changed', {
        status: 'paused',
        remainingMs: remaining,
      });
    });
  }

  async resumeAuction() {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (this.status !== 'paused') {
        throw new AppError('Auction is not paused', 400);
      }

      const tournament = await this._fetchTournament();
      let nextEndsAt = null;
      if (this.currentPlayerId) {
        const ms =
          this.remainingMsOnPause ||
          (Number(tournament.bidTimerSeconds) || auctionConfig.DEFAULT_BID_TIMER_SECONDS) * 1000;
        nextEndsAt = new Date(Date.now() + ms).toISOString();
        this._scheduleBidTimer(nextEndsAt);
      }

      this.status = 'running';
      this.timerEndsAt = nextEndsAt;
      this.remainingMsOnPause = null;

      await this._persistState();
      return this._broadcastSnapshot('auction:status_changed', {
        status: 'running',
        endsAt: nextEndsAt,
      });
    });
  }

  async nextPlayer(specificPlayerId = null) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (this.status === 'slideshow') {
        this.clearSlideshowTimer();
        this.slideshowPlayers = [];
        this.status = 'running';
      }
      if (this.status !== 'running' && this.status !== 'paused') {
        throw new AppError('Start auction first before picking next player', 400);
      }
      if (this.currentPlayerId) {
        throw new AppError('Current player is still active. Mark sold/unsold or skip first.', 400);
      }
      this.status = 'running';
      return this._bringNextPlayerFromQueue(specificPlayerId);
    });
  }

  async skipPlayer() {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!this.currentPlayerId) {
        throw new AppError('No active player to skip', 400);
      }
      this.clearBidTimer();

      const skippedId = this.currentPlayerId;
      // Delete any bids on the skipped round for this player? Keep bids or just reset player to approved
      await supabase
        .from('players')
        .update({ status: 'approved' })
        .eq('id', skippedId)
        .eq('tournament_id', this.tournamentId);

      // Push skipped player to end of queue
      if (!this.playerQueue.includes(skippedId)) {
        this.playerQueue.push(skippedId);
      }

      this.currentPlayerId = null;
      this.currentBid = 0;
      this.highestBidderTeamId = null;
      this.timerEndsAt = null;
      this.remainingMsOnPause = null;

      if (this.status === 'running') {
        return this._bringNextPlayerFromQueue();
      }
      await this._persistState();
      return this._broadcastSnapshot();
    });
  }

  async undoLastBid() {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!this.currentPlayerId) {
        throw new AppError('No active player to undo bids for', 400);
      }

      const [{ data: playerRow, error: pErr }, { data: lastBid, error: bErr }] = await Promise.all([
        supabase
          .from('players')
          .select('id, base_price')
          .eq('id', this.currentPlayerId)
          .maybeSingle(),
        supabase
          .from('auction_bids')
          .select('*')
          .eq('tournament_id', this.tournamentId)
          .eq('player_id', this.currentPlayerId)
          .order('sequence', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      throwIfError(pErr);
      throwIfError(bErr);

      if (!lastBid) {
        throw new AppError('Is player par koi bid undo karne ke liye nahi hai', 400);
      }

      const { error: delErr } = await supabase.from('auction_bids').delete().eq('id', lastBid.id);
      throwIfError(delErr);

      const { data: prevBid, error: prevErr } = await supabase
        .from('auction_bids')
        .select('*')
        .eq('tournament_id', this.tournamentId)
        .eq('player_id', this.currentPlayerId)
        .order('sequence', { ascending: false })
        .limit(1)
        .maybeSingle();
      throwIfError(prevErr);

      const basePrice =
        playerRow && Number(playerRow.base_price) > 0
          ? Number(playerRow.base_price)
          : auctionConfig.BASE_PRICE;

      this.currentBid = prevBid ? Number(prevBid.amount) : basePrice;
      this.highestBidderTeamId = prevBid ? prevBid.team_id : null;
      this.bidSequence += 1;

      if (this.status === 'running') {
        const tournament = await this._fetchTournament();
        const timerSec =
          Number(tournament.bidTimerSeconds) || auctionConfig.DEFAULT_BID_TIMER_SECONDS;
        this.timerEndsAt = new Date(Date.now() + timerSec * 1000).toISOString();
        this._scheduleBidTimer(this.timerEndsAt);
      }

      await this._persistState();
      return this._broadcastSnapshot();
    });
  }

  async markSold() {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!this.currentPlayerId) throw new AppError('No active player', 400);
      if (!this.highestBidderTeamId) {
        throw new AppError('Abhi koi bid nahi aayi hai. Unsold mark karein.', 400);
      }
      return this._finalizeSoldInternal();
    });
  }

  async markUnsold() {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!this.currentPlayerId) throw new AppError('No active player', 400);
      return this._finalizeUnsoldInternal();
    });
  }

  async revertSoldPlayer(playerId) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!playerId) throw new AppError('playerId is required', 400);

      // Atomic Postgres transaction: refund purse, decrement squad, set player approved
      const { error: rpcErr } = await supabase.rpc('revert_player_sale', {
        p_tournament_id: this.tournamentId,
        p_player_id: playerId,
      });
      throwIfError(rpcErr);

      // Put reverted player at the front of the queue
      this.playerQueue = [playerId, ...this.playerQueue.filter((id) => String(id) !== String(playerId))];
      if (this.status === 'finished') {
        this.status = 'paused';
      }

      await this._persistState();
      return this._broadcastSnapshot();
    });
  }

  async reAuctionUnsold() {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      const { data: unsoldRows, error } = await supabase
        .from('players')
        .update({
          status: 'approved',
          sold_price: null,
          sold_to_team_id: null,
          sold_at: null,
        })
        .eq('tournament_id', this.tournamentId)
        .eq('status', 'unsold')
        .select('id');
      throwIfError(error);

      const movedIds = (unsoldRows || []).map((r) => r.id);
      for (const id of movedIds) {
        if (!this.playerQueue.includes(id)) {
          this.playerQueue.push(id);
        }
      }

      if (this.status === 'finished' && movedIds.length > 0) {
        this.status = 'paused';
      }

      await this._persistState();
      const snapshot = await this._broadcastSnapshot();
      return { movedCount: movedIds.length, snapshot };
    });
  }

  async endAuction() {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      this.clearAllTimers();

      if (this.currentPlayerId) {
        await supabase
          .from('players')
          .update({ status: 'approved' })
          .eq('id', this.currentPlayerId)
          .eq('tournament_id', this.tournamentId);
      }

      this.status = 'finished';
      this.currentPlayerId = null;
      this.currentBid = 0;
      this.highestBidderTeamId = null;
      this.timerEndsAt = null;
      this.remainingMsOnPause = null;
      this.slideshowPlayers = [];

      await this._persistState();
      return this._broadcastSnapshot('auction:status_changed', {
        status: 'finished',
        endsAt: null,
        remainingMs: null,
      });
    });
  }
}

module.exports = AuctionSession;
