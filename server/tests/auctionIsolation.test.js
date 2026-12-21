const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

// Resolve socket.io-client from client/node_modules so no extra install is needed
const { io: ioClient } = require(path.resolve(
  __dirname,
  '../../client/node_modules/socket.io-client'
));

const env = require('../src/config/env');

// ---- In-memory Supabase mock for fast, deterministic 10-tournament isolation testing ----
function createInMemorySupabase() {
  const db = {
    tournaments: [],
    teams: [],
    players: [],
    users: [],
    invite_links: [],
    auction_state: [],
    auction_bids: [],
    auction_audit_log: [],
    auction_auto_bids: [],
    team_strategy_notes: [],
  };

  function makeQuery(table) {
    const state = {
      table,
      op: 'select',
      payload: null,
      filters: [],
      orderBy: null,
      limitCount: null,
      singleMode: null,
    };

    const exec = () => {
      let rows = db[table];
      const match = (r) =>
        state.filters.every(([kind, col, val]) => {
          if (kind === 'eq') return String(r[col]) === String(val);
          if (kind === 'in') return val.map(String).includes(String(r[col]));
          return true;
        });

      if (state.op === 'select') {
        let res = rows.filter(match).map((r) => ({ ...r }));
        if (table === 'auction_bids') {
          res = res.map((b) => ({
            ...b,
            team: db.teams.find((t) => String(t.id) === String(b.team_id)) || null,
          }));
        }
        if (state.orderBy) {
          const [col, asc] = state.orderBy;
          res.sort((a, b) => {
            if (a[col] < b[col]) return asc ? -1 : 1;
            if (a[col] > b[col]) return asc ? 1 : -1;
            return 0;
          });
        }
        if (state.limitCount != null) res = res.slice(0, state.limitCount);
        if (state.singleMode === 'single') {
          return res[0] ? { data: res[0], error: null } : { data: null, error: { message: 'Not found' } };
        }
        if (state.singleMode === 'maybeSingle') {
          return { data: res[0] || null, error: null };
        }
        return { data: res, error: null };
      }

      if (state.op === 'insert') {
        const items = Array.isArray(state.payload) ? state.payload : [state.payload];
        const inserted = [];
        for (const item of items) {
          if (table === 'auction_bids' && item.client_bid_id) {
            const dup = db.auction_bids.find(
              (b) =>
                String(b.tournament_id) === String(item.tournament_id) &&
                b.client_bid_id === item.client_bid_id
            );
            if (dup) {
              return { data: null, error: { code: '23505', message: 'Duplicate client_bid_id' } };
            }
          }
          const row = {
            id: item.id || crypto.randomUUID(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...item,
          };
          db[table].push(row);
          inserted.push({ ...row });
        }
        if (table === 'auction_bids') {
          inserted.forEach((b) => {
            b.team = db.teams.find((t) => String(t.id) === String(b.team_id)) || null;
          });
        }
        if (state.singleMode) return { data: inserted[0], error: null };
        return { data: inserted, error: null };
      }

      if (state.op === 'upsert') {
        const item = state.payload;
        if (table === 'auction_auto_bids') {
          const idx = db.auction_auto_bids.findIndex(
            (r) =>
              String(r.tournament_id) === String(item.tournament_id) &&
              String(r.player_id) === String(item.player_id) &&
              String(r.team_id) === String(item.team_id)
          );
          let row;
          if (idx >= 0) {
            db.auction_auto_bids[idx] = { ...db.auction_auto_bids[idx], ...item };
            row = { ...db.auction_auto_bids[idx] };
          } else {
            row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...item };
            db.auction_auto_bids.push(row);
          }
          return { data: row, error: null };
        }
        const idx = db.auction_state.findIndex(
          (r) => String(r.tournament_id) === String(item.tournament_id)
        );
        let row;
        if (idx >= 0) {
          db.auction_state[idx] = { ...db.auction_state[idx], ...item };
          row = { ...db.auction_state[idx] };
        } else {
          row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...item };
          db.auction_state.push(row);
        }
        return { data: row, error: null };
      }

      if (state.op === 'update') {
        const updated = [];
        for (let i = 0; i < rows.length; i += 1) {
          if (match(rows[i])) {
            rows[i] = { ...rows[i], ...state.payload, updated_at: new Date().toISOString() };
            updated.push({ ...rows[i] });
          }
        }
        if (state.singleMode) return { data: updated[0] || null, error: null };
        return { data: updated, error: null };
      }

      if (state.op === 'delete') {
        const remaining = [];
        const deleted = [];
        for (const r of rows) {
          if (match(r)) deleted.push(r);
          else remaining.push(r);
        }
        db[table] = remaining;
        return { data: deleted, error: null };
      }

      return { data: null, error: null };
    };

    const builder = {
      select() {
        return builder;
      },
      insert(payload) {
        state.op = 'insert';
        state.payload = payload;
        return builder;
      },
      upsert(payload) {
        state.op = 'upsert';
        state.payload = payload;
        return builder;
      },
      update(payload) {
        state.op = 'update';
        state.payload = payload;
        return builder;
      },
      delete() {
        state.op = 'delete';
        return builder;
      },
      eq(col, val) {
        state.filters.push(['eq', col, val]);
        return builder;
      },
      in(col, val) {
        state.filters.push(['in', col, val]);
        return builder;
      },
      order(col, opts = {}) {
        state.orderBy = [col, opts.ascending !== false];
        return builder;
      },
      limit(n) {
        state.limitCount = n;
        return builder;
      },
      single() {
        state.singleMode = 'single';
        return Promise.resolve(exec());
      },
      maybeSingle() {
        state.singleMode = 'maybeSingle';
        return Promise.resolve(exec());
      },
      then(resolve, reject) {
        return Promise.resolve(exec()).then(resolve, reject);
      },
    };
    return builder;
  }

  const supabase = {
    from: (table) => makeQuery(table),
    auth: {
      getUser: async () => ({ data: null, error: new Error('Not a Supabase token') }),
    },
    rpc: async (fnName, args) => {
      if (fnName === 'finalize_player_sale') {
        const player = db.players.find((p) => p.id === args.p_player_id);
        const team = db.teams.find((t) => t.id === args.p_team_id);
        if (!player || !team) return { error: { message: 'Missing player or team' } };
        if (team.remaining_purse < args.p_amount) return { error: { message: 'Insufficient purse' } };
        team.remaining_purse -= args.p_amount;
        team.players_bought += 1;
        player.status = 'sold';
        player.sold_price = args.p_amount;
        player.sold_to_team_id = team.id;
        return { data: { player_id: player.id, team_id: team.id }, error: null };
      }
      return { error: { message: `Unknown RPC ${fnName}` } };
    },
  };

  return { db, supabase };
}

test('10 concurrent tournaments run in complete isolation with zero event leaks and accurate purses', async () => {
  const { db, supabase } = createInMemorySupabase();

  // Inject mock supabase before loading AuctionManager & auctionHandlers
  const supabaseConfigPath = require.resolve('../src/config/supabase');
  const realSupabaseModule = require(supabaseConfigPath);
  require.cache[supabaseConfigPath].exports = {
    ...realSupabaseModule,
    supabase,
  };

  const auctionManager = require('../src/sockets/AuctionManager');
  const { attachSocketHandlers } = require('../src/sockets/auctionHandlers');

  const server = http.createServer();
  const io = new Server(server, { cors: { origin: '*' } });
  attachSocketHandlers(io);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // Seed 10 tournaments, each with 1 organizer, 2 teams + 2 captains, and 2 players
  const tournaments = [];
  const organizerId = crypto.randomUUID();
  db.users.push({
    id: organizerId,
    name: 'Master Organizer',
    email: 'org@test.com',
    role: 'admin',
    team_id: null,
  });
  const orgToken = jwt.sign({ sub: organizerId, role: 'admin' }, env.jwtSecret, { expiresIn: '1h' });

  for (let i = 0; i < 10; i += 1) {
    const tId = crypto.randomUUID();
    db.tournaments.push({
      id: tId,
      name: `Tournament ${i + 1}`,
      sport: 'Cricket',
      team_purse: 100000,
      min_squad_size: 2,
      max_squad_size: 5,
      bid_timer_seconds: 20,
      increment_slabs: [],
      base_price_categories: [],
      is_active: true,
    });

    const teamAId = crypto.randomUUID();
    const teamBId = crypto.randomUUID();
    db.teams.push(
      {
        id: teamAId,
        tournament_id: tId,
        name: `T${i + 1} Alpha`,
        short_name: 'ALP',
        color: '#f59e0b',
        total_purse: 100000,
        remaining_purse: 100000,
        players_bought: 0,
      },
      {
        id: teamBId,
        tournament_id: tId,
        name: `T${i + 1} Beta`,
        short_name: 'BET',
        color: '#0ea5e9',
        total_purse: 100000,
        remaining_purse: 100000,
        players_bought: 0,
      }
    );

    const capAId = crypto.randomUUID();
    const capBId = crypto.randomUUID();
    db.users.push(
      { id: capAId, name: `CapA-${i}`, email: `ca${i}@t.com`, role: 'owner', team_id: teamAId },
      { id: capBId, name: `CapB-${i}`, email: `cb${i}@t.com`, role: 'owner', team_id: teamBId }
    );

    db.players.push(
      {
        id: crypto.randomUUID(),
        tournament_id: tId,
        name: `Player ${i}-1`,
        role: 'Batsman',
        age: 22,
        category: 'A',
        base_price: 2000,
        status: 'approved',
      },
      {
        id: crypto.randomUUID(),
        tournament_id: tId,
        name: `Player ${i}-2`,
        role: 'Bowler',
        age: 24,
        category: 'A',
        base_price: 2000,
        status: 'approved',
      }
    );

    tournaments.push({
      id: tId,
      teamAId,
      teamBId,
      capAToken: jwt.sign({ sub: capAId, role: 'owner', teamId: teamAId }, env.jwtSecret, {
        expiresIn: '1h',
      }),
      capBToken: jwt.sign({ sub: capBId, role: 'owner', teamId: teamBId }, env.jwtSecret, {
        expiresIn: '1h',
      }),
    });
  }

  const clients = [];
  const connectClient = (token) =>
    new Promise((resolve, reject) => {
      const s = ioClient(baseUrl, {
        transports: ['websocket'],
        auth: token ? { token } : {},
      });
      s.on('connect', () => {
        clients.push(s);
        resolve(s);
      });
      s.on('connect_error', reject);
    });

  const emitAck = (socket, event, payload) =>
    new Promise((resolve) => {
      socket.emit(event, payload, (res) => resolve(res));
    });

  try {
    // 1. Verify invalid token is rejected on connect
    await assert.rejects(connectClient('invalid.jwt.token'));

    // 2. Run all 10 tournaments concurrently
    const leakedEvents = [];

    await Promise.all(
      tournaments.map(async (t) => {
        const [orgSocket, capA, capB, viewer] = await Promise.all([
          connectClient(orgToken),
          connectClient(t.capAToken),
          connectClient(t.capBToken),
          connectClient(null), // anonymous viewer
        ]);

        // Track any cross-tournament event leaks
        for (const s of [orgSocket, capA, capB, viewer]) {
          s.on('auction:state', (snap) => {
            if (snap?.tournamentId && String(snap.tournamentId) !== String(t.id)) {
              leakedEvents.push({ expected: t.id, got: snap.tournamentId, event: 'auction:state' });
            }
          });
          s.on('auction:player_sold', (data) => {
            if (data?.player?.tournamentId && String(data.player.tournamentId) !== String(t.id)) {
              leakedEvents.push({
                expected: t.id,
                got: data.player.tournamentId,
                event: 'auction:player_sold',
              });
            }
          });
        }

        // Join rooms
        const [jOrg, jA, jB, jV] = await Promise.all([
          emitAck(orgSocket, 'join_auction', { tournamentId: t.id }),
          emitAck(capA, 'join_auction', { tournamentId: t.id }),
          emitAck(capB, 'join_auction', { tournamentId: t.id }),
          emitAck(viewer, 'join_auction', { tournamentId: t.id, mode: 'watch' }),
        ]);

        assert.equal(jOrg.role, 'organizer');
        assert.equal(jA.role, 'captain');
        assert.equal(jB.role, 'captain');
        assert.equal(jV.role, 'viewer');

        // Viewer must NOT be allowed to bid or control
        const viewerBidRes = await emitAck(viewer, 'place_bid', {
          tournamentId: t.id,
          bidId: crypto.randomUUID(),
        });
        assert.equal(viewerBidRes.ok, false);

        // Start auction (skip slideshow for fast deterministic test)
        const startRes = await emitAck(orgSocket, 'auction:start', {
          tournamentId: t.id,
          orderMode: 'category',
          skipSlideshow: true,
        });
        assert.equal(startRes.ok, true);

        // CapA bids 2000, CapB bids 3000, CapA bids 4000
        const b1 = await emitAck(capA, 'place_bid', {
          tournamentId: t.id,
          bidId: crypto.randomUUID(),
        });
        assert.equal(b1.ok, true);
        assert.equal(b1.snapshot.state.currentBid, 2000);

        const b2 = await emitAck(capB, 'place_bid', {
          tournamentId: t.id,
          bidId: crypto.randomUUID(),
        });
        assert.equal(b2.ok, true);
        assert.equal(b2.snapshot.state.currentBid, 3000);

        // Rapid bid within 500ms is rate-limited
        const rapid = await emitAck(capA, 'place_bid', {
          tournamentId: t.id,
          bidId: crypto.randomUUID(),
        });
        assert.equal(rapid.ok, false);
        assert.equal(rapid.code, 'RATE_LIMITED');

        // After 550ms cooldown, CapA's bid succeeds
        await new Promise((r) => setTimeout(r, 550));
        const b3 = await emitAck(capA, 'place_bid', {
          tournamentId: t.id,
          bidId: crypto.randomUUID(),
        });
        assert.equal(b3.ok, true);
        assert.equal(b3.snapshot.state.currentBid, 4000);

        // Mark player sold
        const soldRes = await emitAck(orgSocket, 'auction:mark_sold', { tournamentId: t.id });
        assert.equal(soldRes.ok, true);

        // Verify Team A purse deducted by exactly 4000 and playersBought == 1
        const teamA = db.teams.find((x) => x.id === t.teamAId);
        assert.equal(teamA.remaining_purse, 96000);
        assert.equal(teamA.players_bought, 1);

        // End auction cleanly
        const endRes = await emitAck(orgSocket, 'auction:end', { tournamentId: t.id });
        assert.equal(endRes.ok, true);
        assert.equal(endRes.snapshot.state.status, 'finished');
      })
    );

    // 3. Verify captain from Tournament 0 CANNOT join Tournament 1
    const crossCap = await connectClient(tournaments[0].capAToken);
    const crossJoin = await emitAck(crossCap, 'join_auction', {
      tournamentId: tournaments[1].id,
    });
    assert.equal(crossJoin.ok, false);

    assert.equal(leakedEvents.length, 0, `Cross-room leaks detected: ${JSON.stringify(leakedEvents)}`);
  } finally {
    clients.forEach((s) => s.disconnect());
    auctionManager.destroyAll();
    io.close();
    server.close();
  }
});
