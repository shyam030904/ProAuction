const express = require('express');
const XLSX = require('xlsx');
const {
  supabase,
  mapTeam,
  mapPlayer,
  mapBid,
  throwIfError,
} = require('../config/supabase');
const { getActiveTournament } = require('../utils/tournament');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

// GET /api/results (public) - team squads, unsold, leaderboard
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.query.tournamentId);

    const [teamsRes, soldRes, unsoldRes, bidsRes] = await Promise.all([
      supabase
        .from('teams')
        .select('*')
        .eq('tournament_id', tournament._id)
        .order('name', { ascending: true }),
      supabase
        .from('players')
        .select('*, sold_to_team:teams!players_sold_to_team_id_fkey(id, name, short_name, logo, color)')
        .eq('tournament_id', tournament._id)
        .eq('status', 'sold')
        .order('sold_price', { ascending: false }),
      supabase
        .from('players')
        .select('*')
        .eq('tournament_id', tournament._id)
        .eq('status', 'unsold')
        .order('category', { ascending: true })
        .order('name', { ascending: true }),
      supabase
        .from('bids')
        .select('id', { count: 'exact', head: true })
        .eq('tournament_id', tournament._id),
    ]);

    throwIfError(teamsRes.error);
    throwIfError(soldRes.error);
    throwIfError(unsoldRes.error);
    throwIfError(bidsRes.error);

    const teams = (teamsRes.data || []).map(mapTeam);
    const soldPlayers = (soldRes.data || []).map(mapPlayer);
    const unsoldPlayers = (unsoldRes.data || []).map(mapPlayer);
    const totalBids = bidsRes.count || 0;

    const teamSquads = teams.map((team) => {
      const players = soldPlayers.filter(
        (p) => p.soldToTeamId && String(p.soldToTeamId._id || p.soldToTeamId) === String(team._id)
      );
      const totalSpent = players.reduce((acc, p) => acc + (Number(p.soldPrice) || 0), 0);
      return {
        team,
        players,
        totalSpent,
      };
    });

    res.json({
      tournament,
      summary: {
        soldCount: soldPlayers.length,
        unsoldCount: unsoldPlayers.length,
        totalSpentAllTeams: soldPlayers.reduce((a, p) => a + (Number(p.soldPrice) || 0), 0),
        totalBids,
      },
      teamSquads,
      unsoldPlayers,
      leaderboard: soldPlayers.slice(0, 15),
    });
  })
);

// GET /api/results/player/:playerId/bids (public) - bid audit log
router.get(
  '/player/:playerId/bids',
  asyncHandler(async (req, res) => {
    const { data: playerRow, error: playerErr } = await supabase
      .from('players')
      .select('*, sold_to_team:teams!players_sold_to_team_id_fkey(id, name, short_name, logo, color)')
      .eq('id', req.params.playerId)
      .maybeSingle();
    throwIfError(playerErr);
    if (!playerRow) throw new AppError('Player not found', 404);

    const { data: bidRows, error: bidErr } = await supabase
      .from('bids')
      .select('*, team:teams(id, name, short_name, logo, color)')
      .eq('player_id', playerRow.id)
      .order('timestamp', { ascending: false });
    throwIfError(bidErr);

    res.json({
      player: mapPlayer(playerRow),
      bids: (bidRows || []).map(mapBid),
    });
  })
);

// GET /api/results/export (public - downloadable Excel/CSV auction report)
router.get(
  '/export',
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.query.tournamentId);
    const format = String(req.query.format || 'xlsx').toLowerCase();

    const [teamsRes, playersRes] = await Promise.all([
      supabase.from('teams').select('*').eq('tournament_id', tournament._id).order('name'),
      supabase
        .from('players')
        .select('*, sold_to_team:teams!players_sold_to_team_id_fkey(id, name, short_name)')
        .eq('tournament_id', tournament._id)
        .order('status', { ascending: true })
        .order('sold_price', { ascending: false }),
    ]);
    throwIfError(teamsRes.error);
    throwIfError(playersRes.error);

    const playerRows = (playersRes.data || []).map((p) => ({
      Name: p.name,
      Role: p.role,
      Category: p.category,
      Nationality: p.nationality || '-',
      Status: p.status,
      BasePrice: Number(p.base_price || 2000),
      SoldPrice: p.sold_price != null ? Number(p.sold_price) : 0,
      Team: p.sold_to_team?.name || '-',
    }));

    const teamRows = (teamsRes.data || []).map((t) => ({
      Team: t.name,
      ShortName: t.short_name,
      TotalPurse: Number(t.total_purse),
      RemainingPurse: Number(t.remaining_purse),
      Spent: Number(t.total_purse) - Number(t.remaining_purse),
      PlayersBought: Number(t.players_bought || 0),
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(playerRows), 'Players');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(teamRows), 'Teams');

    if (format === 'csv') {
      const csv = XLSX.utils.sheet_to_csv(wb.Sheets.Players);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="auction-report-${tournament._id}.csv"`);
      return res.send(csv);
    }

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="auction-report-${tournament._id}.xlsx"`);
    res.send(buf);
  })
);

module.exports = router;
