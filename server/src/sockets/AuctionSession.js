const auctionConfig = require('../config/auctionConfig');
const {
  supabase,
  mapTournament,
  mapTeam,
  mapPlayer,
  throwIfError,
} = require('../config/supabase');
const { getNextValidBid, getMaxAllowedBid, getMinBasePrice, validateBid } = require('../utils/bidding');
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
 * Owns its own serial mutex, timers, state, queue, auto-bid resolution, and bid idempotency cache.
 * Emits ONLY to `io.to('auction:' + tournamentId)`.
 */
class AuctionSession {
  constructor(tournamentId, io) {
    this.tournamentId = String(tournamentId);
    this.room = `auction:${this.tournamentId}`;
    this.io = io;

    this._queueTail = Promise.resolve();
    this._bidTimer = null;
    this._slideshowTimer = null;

    this.status = 'not_started';
    this.orderMode = 'category';
    this.playerQueue = [];
    this.currentPlayerId = null;
    this.currentBid = 0;
    this.highestBidderTeamId = null;
    this.timerEndsAt = null;
    this.remainingMsOnPause = null;
    this.bidSequence = 0;
    this.lastOutcome = null;

    this.processedBidIds = new Set();
    this.slideshowPlayers = [];
    this.slideshowIndex = 0;
    this.destroyed = false;
  }

  enqueue(fn) {
    const run = this._queueTail.then(() => fn());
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

  async _logAudit({ action, actorUserId = null, actorName = 'Organizer', playerId = null, teamId = null, details = {} }) {
    try {
      await supabase.from('auction_audit_log').insert({
        tournament_id: this.tournamentId,
        actor_user_id: actorUserId,
        actor_name: actorName,
        action,
        player_id: playerId,
        team_id: teamId,
        details,
      });
    } catch (err) {
      console.warn(`[AuctionSession:${this.tournamentId}] Audit log insert failed:`, err.message);
    }
  }

  async getAuditLog(limit = 50) {
    const { data, error } = await supabase
      .from('auction_audit_log')
      .select('*')
      .eq('tournament_id', this.tournamentId)
      .order('created_at', { ascending: false })
      .limit(limit);
    throwIfError(error);
    return data || [];
  }

  async _getTeamSquadPlayers(teamId) {
    const { data, error } = await supabase
      .from('players')
      .select('id, role, is_overseas, sold_price')
      .eq('tournament_id', this.tournamentId)
      .eq('sold_to_team_id', teamId)
      .eq('status', 'sold');
    throwIfError(error);
    return (data || []).map((r) => ({
      id: r.id,
      role: r.role,
      isOverseas: Boolean(r.is_overseas),
      soldPrice: Number(r.sold_price || 0),
    }));
  }

  async getSnapshot() {
    await this._loadRowOrCreate();
    const tournament = await this._fetchTournament();
    const nextQueueId = this.playerQueue[0] || null;

    const [
      currentPlayerRes,
      nextPlayerRes,
      highestTeamRes,
      teamsRes,
      recentBidsRes,
      playerRowsRes,
    ] = await Promise.all([
      this.currentPlayerId
        ? supabase.from('players').select('*').eq('id', this.currentPlayerId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      nextQueueId
        ? supabase
            .from('players')
            .select('id, name, role, category, photo, base_price, nationality, is_overseas')
            .eq('id', nextQueueId)
            .maybeSingle()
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
        .select('id, status, role, is_overseas, sold_to_team_id, sold_price')
        .eq('tournament_id', this.tournamentId),
    ]);

    throwIfError(currentPlayerRes.error);
    throwIfError(nextPlayerRes.error);
    throwIfError(highestTeamRes.error);
    throwIfError(teamsRes.error);
    throwIfError(recentBidsRes.error);
    throwIfError(playerRowsRes.error);

    const currentPlayer = currentPlayerRes.data ? mapPlayer(currentPlayerRes.data) : null;
    const nextPlayerPreview = nextPlayerRes.data ? mapPlayer(nextPlayerRes.data) : null;
    const highestBidderTeam = highestTeamRes.data ? mapTeam(highestTeamRes.data) : null;
    const teams = (teamsRes.data || []).map(mapTeam);
    const recentBids = (recentBidsRes.data || []).map(mapNewBidRow);

    const counts = { registered: 0, approved: 0, 'in-auction': 0, sold: 0, unsold: 0 };
    const soldByTeam = new Map();
    for (const row of playerRowsRes.data || []) {
      if (counts[row.status] !== undefined) counts[row.status] += 1;
      if (row.status === 'sold' && row.sold_to_team_id) {
        const tid = String(row.sold_to_team_id);
        if (!soldByTeam.has(tid)) soldByTeam.set(tid, []);
        soldByTeam.get(tid).push({
          role: row.role,
          isOverseas: Boolean(row.is_overseas),
          soldPrice: Number(row.sold_price || 0),
        });
      }
    }

    const hasBids = Boolean(this.highestBidderTeamId);
    const tournamentBase = getMinBasePrice(tournament);
    const effectiveBase =
      currentPlayer && Number(currentPlayer.basePrice) > 0
        ? Number(currentPlayer.basePrice)
        : tournamentBase;

    const nextValidBid = currentPlayer
      ? getNextValidBid(this.currentBid, effectiveBase, hasBids, tournament.incrementSlabs)
      : 0;

    const enrichedTeams = teams.map((t) => {
      const squad = soldByTeam.get(String(t.id)) || [];
      const roleCounts = {};
      let overseasCount = 0;
      for (const p of squad) {
        roleCounts[p.role] = (roleCounts[p.role] || 0) + 1;
        if (p.isOverseas) overseasCount += 1;
      }
      return {
        ...t,
        maxAllowedBid: getMaxAllowedBid(t, tournament),
        roleCounts,
        overseasCount,
      };
    });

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
        nextPlayerPreview,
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
        this.status = 'running';
        await this._persistState();
        if (!this.currentPlayerId && this.playerQueue.length > 0) {
          await this._bringNextPlayerFromQueue();
        }
      }
    });
  }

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
    const tournamentBase = getMinBasePrice(tournament);
    const basePrice =
      Number(playerRow.base_price) > 0 ? Number(playerRow.base_price) : tournamentBase;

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

  _computeNextEndsAt(tournament) {
    const timerSec = Number(tournament.bidTimerSeconds) || auctionConfig.DEFAULT_BID_TIMER_SECONDS;
    const defaultMs = Date.now() + timerSec * 1000;

    const winSec = Number(tournament.bidExtensionWindowSec || 0);
    const addSec = Number(tournament.bidExtensionAddSec || 0);
    if (winSec > 0 && addSec > 0 && this.timerEndsAt) {
      const currentEndMs = new Date(this.timerEndsAt).getTime();
      const remainingMs = currentEndMs - Date.now();
      if (remainingMs <= winSec * 1000) {
        const extendedMs = Math.max(Date.now(), currentEndMs) + addSec * 1000;
        return {
          endsAt: new Date(Math.max(defaultMs, extendedMs)).toISOString(),
          extended: true,
        };
      }
    }
    return { endsAt: new Date(defaultMs).toISOString(), extended: false };
  }

  async _executeSingleBid({ teamId, userId = null, clientBidId = null, tournament, player }) {
    const [{ data: teamRow, error: tErr }, teamSquadPlayers] = await Promise.all([
      supabase
        .from('teams')
        .select('*')
        .eq('id', teamId)
        .eq('tournament_id', this.tournamentId)
        .maybeSingle(),
      tournament.overseasLimitEnabled || tournament.roleRequirementsEnabled
        ? this._getTeamSquadPlayers(teamId)
        : Promise.resolve(null),
    ]);
    throwIfError(tErr);
    const team = mapTeam(teamRow);
    if (!team) {
      throw new AppError('Invalid team for this tournament', 400);
    }

    const hasBids = Boolean(this.highestBidderTeamId);
    const check = validateBid({
      team,
      tournament,
      player,
      currentBid: this.currentBid,
      hasBids,
      highestBidderTeamId: this.highestBidderTeamId,
      bidAmount: null,
      teamSquadPlayers,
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
      if (bidErr.code === '23505' && clientBidId) {
        this.processedBidIds.add(clientBidId);
        return { duplicate: true };
      }
      throwIfError(bidErr);
    }

    if (clientBidId) {
      this.processedBidIds.add(clientBidId);
    }

    const { endsAt: newEndsAt, extended } = this._computeNextEndsAt(tournament);

    this.currentBid = bidAmount;
    this.highestBidderTeamId = team.id;
    this.timerEndsAt = newEndsAt;
    this.remainingMsOnPause = null;
    this.bidSequence = nextSeq;

    await this._persistState();
    this._scheduleBidTimer(newEndsAt);

    return {
      duplicate: false,
      bid: mapNewBidRow(bidRow),
      team,
      bidAmount,
      newEndsAt,
      extended,
      nextSeq,
    };
  }

  async _processAutoBids(tournament, player) {
    if (!tournament.autoBidEnabled || this.status !== 'running' || !this.currentPlayerId) {
      return;
    }

    for (let step = 0; step < 30; step += 1) {
      const { data: activeAutos, error } = await supabase
        .from('auction_auto_bids')
        .select('*')
        .eq('tournament_id', this.tournamentId)
        .eq('player_id', player.id)
        .eq('is_active', true)
        .order('max_amount', { ascending: false })
        .order('created_at', { ascending: true });
      throwIfError(error);

      if (!activeAutos || activeAutos.length === 0) break;

      const hasBids = Boolean(this.highestBidderTeamId);
      const tournamentBase = getMinBasePrice(tournament);
      const effectiveBase = Number(player.basePrice) > 0 ? Number(player.basePrice) : tournamentBase;
      const neededBid = getNextValidBid(
        this.currentBid,
        effectiveBase,
        hasBids,
        tournament.incrementSlabs
      );

      // Find highest-priority eligible challenger who is not already highest bidder
      let placed = false;
      for (const autoRow of activeAutos) {
        if (
          this.highestBidderTeamId &&
          String(autoRow.team_id) === String(this.highestBidderTeamId)
        ) {
          continue;
        }
        if (Number(autoRow.max_amount) < neededBid) {
          continue;
        }

        try {
          await this._executeSingleBid({
            teamId: autoRow.team_id,
            userId: autoRow.user_id || null,
            clientBidId: `autobid:${player.id}:${this.bidSequence + 1}`,
            tournament,
            player,
          });
          placed = true;
          break;
        } catch {
          // Deactivate auto-bid if team hit purse safety / squad / overseas / role limit
          await supabase
            .from('auction_auto_bids')
            .update({ is_active: false, updated_at: new Date().toISOString() })
            .eq('id', autoRow.id);
        }
      }

      if (!placed) break;
    }
  }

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

      if (clientBidId && this.processedBidIds.has(clientBidId)) {
        return this.getSnapshot();
      }

      if (
        expectedSequence != null &&
        Number.isFinite(Number(expectedSequence)) &&
        Number(expectedSequence) !== this.bidSequence
      ) {
        throw new AppError('Price badal chuka hai, dubara try karein', 409);
      }

      const [tournament, playerRes] = await Promise.all([
        this._fetchTournament(),
        supabase.from('players').select('*').eq('id', this.currentPlayerId).maybeSingle(),
      ]);
      throwIfError(playerRes.error);
      const player = mapPlayer(playerRes.data);
      if (!player) throw new AppError('Active player not found', 400);

      const res = await this._executeSingleBid({
        teamId,
        userId,
        clientBidId,
        tournament,
        player,
      });

      if (res.duplicate) {
        return this.getSnapshot();
      }

      // Let server-side auto-bidders counter-bid if enabled
      await this._processAutoBids(tournament, player);

      return this._broadcastSnapshot('auction:bid_placed', {
        bid: res.bid,
        currentBid: this.currentBid,
        highestBidderTeamId: this.highestBidderTeamId,
        team: {
          id: res.team.id,
          name: res.team.name,
          shortName: res.team.shortName,
          color: res.team.color,
        },
        endsAt: this.timerEndsAt,
        extended: res.extended,
        sequence: this.bidSequence,
      });
    });
  }

  async setAutoBid({ teamId, userId = null, maxAmount }) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      const tournament = await this._fetchTournament();
      if (!tournament.autoBidEnabled) {
        throw new AppError('Auto-bid is disabled for this tournament', 400);
      }
      if (this.status !== 'running' || !this.currentPlayerId) {
        throw new AppError('Auto-bid sirf running player par set kar sakte hain', 400);
      }

      const [{ data: teamRow, error: tErr }, { data: pRow, error: pErr }] = await Promise.all([
        supabase
          .from('teams')
          .select('*')
          .eq('id', teamId)
          .eq('tournament_id', this.tournamentId)
          .maybeSingle(),
        supabase.from('players').select('*').eq('id', this.currentPlayerId).maybeSingle(),
      ]);
      throwIfError(tErr);
      throwIfError(pErr);

      const team = mapTeam(teamRow);
      const player = mapPlayer(pRow);
      if (!team || !player) throw new AppError('Invalid team or player', 400);

      const numericMax = Number(maxAmount);
      const maxAllowed = getMaxAllowedBid(team, tournament);
      if (!Number.isFinite(numericMax) || numericMax <= 0) {
        throw new AppError('Valid max auto-bid amount daalein', 400);
      }
      if (numericMax > maxAllowed || numericMax > Number(team.remainingPurse)) {
        throw new AppError(
          `Max auto-bid purse safety limit (${maxAllowed}) se zyada nahi ho sakta`,
          400
        );
      }

      const { error: upErr } = await supabase.from('auction_auto_bids').upsert(
        {
          tournament_id: this.tournamentId,
          player_id: player.id,
          team_id: team.id,
          user_id: userId,
          max_amount: numericMax,
          is_active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tournament_id,player_id,team_id' }
      );
      throwIfError(upErr);

      await this._processAutoBids(tournament, player);
      return this._broadcastSnapshot();
    });
  }

  async cancelAutoBid({ teamId }) {
    return this.enqueue(async () => {
      if (!this.currentPlayerId) return this.getSnapshot();
      await supabase
        .from('auction_auto_bids')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('tournament_id', this.tournamentId)
        .eq('player_id', this.currentPlayerId)
        .eq('team_id', teamId);
      return this.getSnapshot();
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

  async _finalizeSoldInternal(actor = null) {
    this.clearBidTimer();
    const playerId = this.currentPlayerId;
    const teamId = this.highestBidderTeamId;
    const amount = Number(this.currentBid);

    if (!playerId || !teamId) {
      throw new AppError('No active player or highest bidder to mark sold', 400);
    }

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
      teamLogo: team.logo,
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
    if (actor) {
      await this._logAudit({
        action: 'MARK_SOLD',
        actorUserId: actor.id,
        actorName: actor.name,
        playerId: player.id,
        teamId: team.id,
        details: { amount, playerName: player.name, teamName: team.name },
      });
    }
    return this._broadcastSnapshot('auction:player_sold', { player, team, amount, outcome });
  }

  async _finalizeUnsoldInternal(actor = null) {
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
    if (actor) {
      await this._logAudit({
        action: 'MARK_UNSOLD',
        actorUserId: actor.id,
        actorName: actor.name,
        playerId: player.id,
        details: { playerName: player.name },
      });
    }
    return this._broadcastSnapshot('auction:player_unsold', { player, outcome });
  }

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

  async skipPlayer(actor = null) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!this.currentPlayerId) {
        throw new AppError('No active player to skip', 400);
      }
      this.clearBidTimer();

      const skippedId = this.currentPlayerId;
      await supabase
        .from('players')
        .update({ status: 'approved' })
        .eq('id', skippedId)
        .eq('tournament_id', this.tournamentId);

      if (!this.playerQueue.includes(skippedId)) {
        this.playerQueue.push(skippedId);
      }

      await this._logAudit({
        action: 'SKIP_PLAYER',
        actorUserId: actor?.id || null,
        actorName: actor?.name || 'Organizer',
        playerId: skippedId,
      });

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

  async undoLastBid(actor = null) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!this.currentPlayerId) {
        throw new AppError('No active player to undo bids for', 400);
      }

      const [{ data: playerRow, error: pErr }, { data: lastBid, error: bErr }] = await Promise.all([
        supabase
          .from('players')
          .select('id, name, base_price')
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

      const tournament = await this._fetchTournament();
      const tournamentBase = getMinBasePrice(tournament);
      const basePrice =
        playerRow && Number(playerRow.base_price) > 0
          ? Number(playerRow.base_price)
          : tournamentBase;

      this.currentBid = prevBid ? Number(prevBid.amount) : basePrice;
      this.highestBidderTeamId = prevBid ? prevBid.team_id : null;
      this.bidSequence += 1;

      if (this.status === 'running') {
        const timerSec =
          Number(tournament.bidTimerSeconds) || auctionConfig.DEFAULT_BID_TIMER_SECONDS;
        this.timerEndsAt = new Date(Date.now() + timerSec * 1000).toISOString();
        this._scheduleBidTimer(this.timerEndsAt);
      }

      await this._persistState();
      await this._logAudit({
        action: 'UNDO_BID',
        actorUserId: actor?.id || null,
        actorName: actor?.name || 'Organizer',
        playerId: this.currentPlayerId,
        teamId: lastBid.team_id,
        details: {
          removedAmount: Number(lastBid.amount),
          restoredAmount: this.currentBid,
          playerName: playerRow?.name || '',
        },
      });
      return this._broadcastSnapshot();
    });
  }

  async markSold(actor = null) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!this.currentPlayerId) throw new AppError('No active player', 400);
      if (!this.highestBidderTeamId) {
        throw new AppError('Abhi koi bid nahi aayi hai. Unsold mark karein.', 400);
      }
      return this._finalizeSoldInternal(actor);
    });
  }

  async markUnsold(actor = null) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!this.currentPlayerId) throw new AppError('No active player', 400);
      return this._finalizeUnsoldInternal(actor);
    });
  }

  async revertSoldPlayer(playerId, actor = null) {
    return this.enqueue(async () => {
      await this._loadRowOrCreate();
      if (!playerId) throw new AppError('playerId is required', 400);

      const { data: rpcRes, error: rpcErr } = await supabase.rpc('revert_player_sale', {
        p_tournament_id: this.tournamentId,
        p_player_id: playerId,
      });
      throwIfError(rpcErr);

      this.playerQueue = [playerId, ...this.playerQueue.filter((id) => String(id) !== String(playerId))];
      if (this.status === 'finished') {
        this.status = 'paused';
      }

      await this._persistState();
      await this._logAudit({
        action: 'REVERT_SOLD',
        actorUserId: actor?.id || null,
        actorName: actor?.name || 'Organizer',
        playerId,
        teamId: rpcRes?.team_id || null,
        details: { refundedAmount: rpcRes?.refunded_amount || 0 },
      });
      return this._broadcastSnapshot();
    });
  }

  async reAuctionUnsold(actor = null) {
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
      await this._logAudit({
        action: 'REAUCTION_UNSOLD',
        actorUserId: actor?.id || null,
        actorName: actor?.name || 'Organizer',
        details: { movedCount: movedIds.length },
      });
      const snapshot = await this._broadcastSnapshot();
      return { movedCount: movedIds.length, snapshot };
    });
  }

  async endAuction(actor = null) {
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
      await this._logAudit({
        action: 'END_AUCTION',
        actorUserId: actor?.id || null,
        actorName: actor?.name || 'Organizer',
      });
      return this._broadcastSnapshot('auction:status_changed', {
        status: 'finished',
        endsAt: null,
        remainingMs: null,
      });
    });
  }
}

module.exports = AuctionSession;
