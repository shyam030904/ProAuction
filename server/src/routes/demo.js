const express = require('express');
const { supabase, mapTournament, throwIfError } = require('../config/supabase');
const { authenticate, authorize } = require('../middleware/auth');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

const DEMO_TOURNAMENT_NAME = '[DEMO] Practice Tournament';

const DEMO_TEAMS = [
  { name: 'Mumbai Mavericks', short_name: 'MMV', owner_name: 'Rohit Patil', captain_role: 'Batsman', color: '#0ea5e9' },
  { name: 'Thane Titans', short_name: 'TTN', owner_name: 'Aman Sheikh', captain_role: 'All-rounder', color: '#f59e0b' },
  { name: 'Kalyan Knights', short_name: 'KKN', owner_name: 'Vikas Yadav', captain_role: 'Bowler', color: '#10b981' },
  { name: 'Navi Mumbai Warriors', short_name: 'NMW', owner_name: 'Imran Khan', captain_role: 'Wicketkeeper', color: '#8b5cf6' },
];

const DEMO_PLAYERS = [
  // Batsman
  { name: 'Aarav Sharma', age: 22, role: 'Batsman' },
  { name: 'Karan Mehta', age: 24, role: 'Batsman' },
  { name: 'Rahul Verma', age: 19, role: 'Batsman' },
  { name: 'Sanket Jadhav', age: 27, role: 'Batsman' },
  { name: 'Faizan Ansari', age: 21, role: 'Batsman' },
  { name: 'Deepak Rane', age: 30, role: 'Batsman' },
  { name: 'Nikhil Shah', age: 25, role: 'Batsman' },
  // Bowler
  { name: 'Rohan Kulkarni', age: 23, role: 'Bowler' },
  { name: 'Zaid Qureshi', age: 26, role: 'Bowler' },
  { name: 'Prathamesh More', age: 20, role: 'Bowler' },
  { name: 'Sumit Chauhan', age: 28, role: 'Bowler' },
  { name: 'Akash Pawar', age: 22, role: 'Bowler' },
  { name: 'Tanmay Desai', age: 24, role: 'Bowler' },
  { name: 'Yash Gupta', age: 18, role: 'Bowler' },
  // All-rounder
  { name: 'Omkar Shinde', age: 25, role: 'All-rounder' },
  { name: 'Arjun Nair', age: 29, role: 'All-rounder' },
  { name: 'Sahil Khan', age: 23, role: 'All-rounder' },
  { name: 'Vivek Tiwari', age: 26, role: 'All-rounder' },
  { name: 'Harsh Joshi', age: 21, role: 'All-rounder' },
  { name: 'Ganesh Sawant', age: 31, role: 'All-rounder' },
  { name: 'Mohit Singh', age: 24, role: 'All-rounder' },
  // Wicketkeeper
  { name: 'Aditya Kamble', age: 22, role: 'Wicketkeeper' },
  { name: 'Rizwan Shaikh', age: 27, role: 'Wicketkeeper' },
  { name: 'Pranav Naik', age: 20, role: 'Wicketkeeper' },
  { name: 'Ankit Mishra', age: 25, role: 'Wicketkeeper' },
  { name: 'Siddhesh Gaikwad', age: 23, role: 'Wicketkeeper' },
  { name: 'Kunal Bhatt', age: 28, role: 'Wicketkeeper' },
  { name: 'Dev Malhotra', age: 19, role: 'Wicketkeeper' },
];

function isEnabled() {
  return process.env.ENABLE_DEMO_TOOLS === 'true';
}

function requireDemoEnabled(_req, res, next) {
  if (!isEnabled()) {
    return res.status(404).json({ error: 'Not found' });
  }
  return next();
}

async function deleteExistingDemoTournaments() {
  const { data: demos, error: findErr } = await supabase
    .from('tournaments')
    .select('id, name')
    .like('name', '[DEMO]%');
  throwIfError(findErr);

  if (!demos || demos.length === 0) {
    return 0;
  }

  for (const demo of demos) {
    for (const table of ['bids', 'auction_states', 'invite_links', 'players', 'teams']) {
      const { error } = await supabase.from(table).delete().eq('tournament_id', demo.id);
      throwIfError(error);
    }
    const { error: delTournErr } = await supabase.from('tournaments').delete().eq('id', demo.id);
    throwIfError(delTournErr);
  }

  return demos.length;
}

// GET /api/demo/status
router.get('/status', (_req, res) => {
  res.json({ enabled: isEnabled() });
});

// POST /api/demo/seed (admin only, enabled only when ENABLE_DEMO_TOOLS=true)
router.post(
  '/seed',
  requireDemoEnabled,
  authenticate,
  authorize('admin'),
  asyncHandler(async (_req, res) => {
    await deleteExistingDemoTournaments();

    // Deactivate other tournaments so the demo tournament becomes active
    const { error: deactErr } = await supabase
      .from('tournaments')
      .update({ is_active: false })
      .neq('id', '00000000-0000-0000-0000-000000000000');
    throwIfError(deactErr);

    const nowIso = new Date().toISOString();
    const baseTournamentRow = {
      name: DEMO_TOURNAMENT_NAME,
      sport: 'Cricket',
      logo: '',
      date: nowIso,
      venue: 'Practice Ground',
      total_teams: 4,
      total_players: 28,
      team_purse: 100000,
      min_squad_size: 7,
      max_squad_size: 7,
      bid_timer_seconds: 20,
      base_price_categories: [{ code: 'A', label: 'Standard', price: 2000 }],
      increment_slabs: [
        { upTo: 30000, increment: 2000 },
        { upTo: null, increment: 5000 },
      ],
      is_active: true,
    };

    // Include captains_completed_at and players_completed_at only if those columns exist
    let createdTournament;
    const { data: tWithComp, error: tErr1 } = await supabase
      .from('tournaments')
      .insert({
        ...baseTournamentRow,
        captains_completed_at: nowIso,
        players_completed_at: nowIso,
      })
      .select('*')
      .single();

    if (tErr1 && /column/i.test(tErr1.message || '')) {
      const { data: tFallback, error: tErr2 } = await supabase
        .from('tournaments')
        .insert(baseTournamentRow)
        .select('*')
        .single();
      throwIfError(tErr2);
      createdTournament = tFallback;
    } else {
      throwIfError(tErr1);
      createdTournament = tWithComp;
    }

    // Create 4 teams (captains)
    const teamRowsWithRole = DEMO_TEAMS.map((t) => ({
      tournament_id: createdTournament.id,
      name: t.name,
      short_name: t.short_name,
      logo: '',
      color: t.color,
      owner_name: t.owner_name,
      owner_email: '',
      owner_user_id: null,
      captain_role: t.captain_role,
      total_purse: 100000,
      remaining_purse: 100000,
      players_bought: 0,
    }));

    const { error: teamsErr1 } = await supabase.from('teams').insert(teamRowsWithRole);
    if (teamsErr1 && /column/i.test(teamsErr1.message || '')) {
      const teamRowsFallback = teamRowsWithRole.map(({ captain_role: _cr, ...rest }) => rest);
      const { error: teamsErr2 } = await supabase.from('teams').insert(teamRowsFallback);
      throwIfError(teamsErr2);
    } else {
      throwIfError(teamsErr1);
    }

    // Create 28 players (status = 'approved' so they are immediately available in the auction pool)
    const playerRows = DEMO_PLAYERS.map((p, idx) => ({
      tournament_id: createdTournament.id,
      name: p.name,
      photo: '',
      role: p.role,
      age: p.age,
      area: 'Demo',
      phone: String(9000000001 + idx),
      category: 'A',
      base_price: 2000,
      status: 'approved',
      notes: '',
    }));

    const { error: playersErr } = await supabase.from('players').insert(playerRows);
    throwIfError(playersErr);

    // Verify real database counts for this tournament id
    const [{ count: verifiedTeams, error: vtErr }, { count: verifiedPlayers, error: vpErr }] =
      await Promise.all([
        supabase
          .from('teams')
          .select('id', { count: 'exact', head: true })
          .eq('tournament_id', createdTournament.id),
        supabase
          .from('players')
          .select('id', { count: 'exact', head: true })
          .eq('tournament_id', createdTournament.id),
      ]);
    throwIfError(vtErr);
    throwIfError(vpErr);

    if (Number(verifiedTeams || 0) !== 4 || Number(verifiedPlayers || 0) !== 28) {
      throw new AppError(
        `Demo seed count mismatch (expected 4 teams and 28 players, got ${verifiedTeams} teams and ${verifiedPlayers} players)`,
        500
      );
    }

    res.status(201).json({
      message: 'Demo tournament loaded (4 captains, 28 players)',
      tournament: mapTournament(createdTournament),
      counts: {
        teams: Number(verifiedTeams),
        players: Number(verifiedPlayers),
      },
    });
  })
);

// DELETE /api/demo (admin only, enabled only when ENABLE_DEMO_TOOLS=true)
router.delete(
  '/',
  requireDemoEnabled,
  authenticate,
  authorize('admin'),
  asyncHandler(async (_req, res) => {
    const deletedCount = await deleteExistingDemoTournaments();
    if (deletedCount === 0) {
      return res.json({ message: 'No demo tournament found to delete', deleted: 0 });
    }

    // If no tournament is active, make the most recently updated non-demo tournament active
    const { data: activeRow, error: activeErr } = await supabase
      .from('tournaments')
      .select('id')
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();
    throwIfError(activeErr);

    if (!activeRow) {
      const { data: latest, error: latestErr } = await supabase
        .from('tournaments')
        .select('id')
        .not('name', 'like', '[DEMO]%')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      throwIfError(latestErr);

      if (latest) {
        const { error: actErr } = await supabase
          .from('tournaments')
          .update({ is_active: true })
          .eq('id', latest.id);
        throwIfError(actErr);
      }
    }

    res.json({ message: 'Demo tournament deleted', deleted: deletedCount });
  })
);

module.exports = router;
