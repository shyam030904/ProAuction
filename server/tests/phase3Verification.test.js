const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { validateBid, getMaxAllowedBid } = require('../src/utils/bidding');

test('Phase 3: Auto-bid / manual bid respects purse safety, overseas limit, and role requirements', () => {
  const tournament = {
    minSquadSize: 5,
    maxSquadSize: 10,
    defaultBasePrice: 2000,
    overseasLimitEnabled: true,
    maxOverseasPerTeam: 2,
    roleRequirementsEnabled: true,
    roleRequirements: { Bowler: 2 },
    incrementSlabs: [
      { upTo: 30000, increment: 1000 },
      { upTo: null, increment: 5000 },
    ],
  };

  const team = {
    _id: 'team-1',
    id: 'team-1',
    remainingPurse: 100000,
    playersBought: 0,
  };

  // Purse safety: 5 min squad, 0 bought -> must reserve 4 * 2000 = 8000 -> maxAllowed = 92000
  assert.equal(getMaxAllowedBid(team, tournament), 92000);

  // Overseas limit check: already has 2 overseas players -> 3rd overseas rejected
  const overseasCheck = validateBid({
    team: { ...team, playersBought: 2 },
    tournament,
    player: { id: 'p-os', basePrice: 2000, role: 'Batsman', isOverseas: true },
    currentBid: 2000,
    hasBids: false,
    highestBidderTeamId: null,
    bidAmount: 2000,
    teamSquadPlayers: [
      { role: 'Batsman', isOverseas: true },
      { role: 'Bowler', isOverseas: true },
    ],
  });
  assert.equal(overseasCheck.ok, false);
  assert.equal(overseasCheck.code, 'OVERSEAS_LIMIT_REACHED');

  // Role requirement check: 9 bought (0 bowlers), maxSquad=10, needs 2 bowlers -> buying a Batsman leaves 0 slots for 2 bowlers!
  const roleCheck = validateBid({
    team: { ...team, playersBought: 9 },
    tournament,
    player: { id: 'p-bat', basePrice: 2000, role: 'Batsman', isOverseas: false },
    currentBid: 2000,
    hasBids: false,
    highestBidderTeamId: null,
    bidAmount: 2000,
    teamSquadPlayers: Array.from({ length: 9 }, () => ({ role: 'Batsman', isOverseas: false })),
  });
  assert.equal(roleCheck.ok, false);
  assert.equal(roleCheck.code, 'ROLE_REQUIREMENT_CONFLICT');
});

test('Phase 3: Last-second bid extension & duplicate idempotency in AuctionSession', async () => {
  // Reuse in-memory mock pattern by stubbing supabase
  const supabaseConfigPath = require.resolve('../src/config/supabase');
  const realMod = require(supabaseConfigPath);

  const tId = crypto.randomUUID();
  const pId = crypto.randomUUID();
  const teamAId = crypto.randomUUID();
  const teamBId = crypto.randomUUID();

  const stateRow = {
    id: crypto.randomUUID(),
    tournament_id: tId,
    status: 'running',
    order_mode: 'category',
    player_queue: [],
    current_player_id: pId,
    current_bid: 2000,
    highest_bidder_team_id: null,
    timer_ends_at: new Date(Date.now() + 2000).toISOString(), // 2 seconds left (inside 5s window!)
    remaining_ms_on_pause: null,
    bid_sequence: 0,
    last_outcome: null,
  };

  const bids = [];

  const mockSupabase = {
    from(table) {
      let op = 'select';
      let payload = null;
      let wantSingle = false;
      const eqs = {};
      const chain = {
        select: () => chain,
        insert: (p) => {
          op = 'insert';
          payload = p;
          return chain;
        },
        upsert: (p) => {
          op = 'upsert';
          payload = p;
          return chain;
        },
        update: (p) => {
          op = 'update';
          payload = p;
          return chain;
        },
        eq: (k, v) => {
          eqs[k] = v;
          return chain;
        },
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        single: async () => {
          wantSingle = true;
          return chain._exec();
        },
        maybeSingle: async () => {
          wantSingle = true;
          return chain._exec();
        },
        then: (res, rej) => Promise.resolve(chain._exec()).then(res, rej),
        _exec() {
          if (table === 'tournaments') {
            return {
              data: {
                id: tId,
                name: 'Ext Test',
                sport: 'Cricket',
                team_purse: 100000,
                min_squad_size: 2,
                max_squad_size: 5,
                bid_timer_seconds: 10,
                default_base_price: 2000,
                auto_bid_enabled: false,
                bid_extension_window_sec: 5,
                bid_extension_add_sec: 15,
                increment_slabs: [],
                base_price_categories: [],
              },
              error: null,
            };
          }
          if (table === 'players') {
            const pObj = { id: pId, tournament_id: tId, name: 'Virat', role: 'Batsman', age: 30, base_price: 2000, status: 'in-auction' };
            return {
              data: wantSingle ? pObj : [pObj],
              error: null,
            };
          }
          if (table === 'teams') {
            if (eqs.id === teamAId) {
              return { data: { id: teamAId, tournament_id: tId, name: 'Team A', short_name: 'TA', total_purse: 100000, remaining_purse: 100000, players_bought: 0 }, error: null };
            }
            if (eqs.id === teamBId) {
              return { data: { id: teamBId, tournament_id: tId, name: 'Team B', short_name: 'TB', total_purse: 100000, remaining_purse: 100000, players_bought: 0 }, error: null };
            }
            return {
              data: [
                { id: teamAId, tournament_id: tId, name: 'Team A', short_name: 'TA', total_purse: 100000, remaining_purse: 100000, players_bought: 0 },
                { id: teamBId, tournament_id: tId, name: 'Team B', short_name: 'TB', total_purse: 100000, remaining_purse: 100000, players_bought: 0 },
              ],
              error: null,
            };
          }
          if (table === 'auction_state') {
            if (op === 'upsert') Object.assign(stateRow, payload);
            return { data: stateRow, error: null };
          }
          if (table === 'auction_bids') {
            if (op === 'insert') {
              if (payload.client_bid_id && bids.some((b) => b.client_bid_id === payload.client_bid_id)) {
                return { data: null, error: { code: '23505', message: 'Duplicate' } };
              }
              const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...payload };
              bids.push(row);
              return { data: row, error: null };
            }
            return { data: bids, error: null };
          }
          return { data: [], error: null };
        },
      };
      return chain;
    },
    rpc: async () => ({ data: {}, error: null }),
  };

  require.cache[supabaseConfigPath].exports = { ...realMod, supabase: mockSupabase };
  // Clear cached AuctionSession so it picks up mockSupabase
  delete require.cache[require.resolve('../src/sockets/AuctionSession')];
  const AuctionSession = require('../src/sockets/AuctionSession');

  const emitted = [];
  const fakeIo = { to: () => ({ emit: (ev, data) => emitted.push({ ev, data }) }) };
  const session = new AuctionSession(tId, fakeIo);

  const bidId = crypto.randomUUID();
  const snap1 = await session.placeBid({ teamId: teamAId, clientBidId: bidId });
  assert.equal(snap1.state.currentBid, 2000);
  // Extension of +15s should push endsAt at least 14s into the future
  const msLeft = new Date(snap1.state.endsAt).getTime() - Date.now();
  assert.ok(msLeft >= 14000, `Expected extended timer >= 14000ms, got ${msLeft}ms`);

  // Duplicate bidId must be idempotent (does NOT change currentBid or sequence)
  const snapDup = await session.placeBid({ teamId: teamBId, clientBidId: bidId });
  assert.equal(snapDup.state.currentBid, 2000);
  assert.equal(snapDup.state.sequence, 1);

  session.destroy();
});
