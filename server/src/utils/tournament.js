const { supabase, mapTournament, throwIfError } = require('../config/supabase');
const { AppError } = require('./errors');

async function getActiveTournament(tournamentId = null) {
  let row = null;
  if (tournamentId) {
    const { data, error } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', tournamentId)
      .maybeSingle();
    throwIfError(error);
    row = data;
  } else {
    const { data, error } = await supabase
      .from('tournaments')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    throwIfError(error);
    row = data;

    if (!row) {
      const { data: fallback, error: fbErr } = await supabase
        .from('tournaments')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      throwIfError(fbErr);
      row = fallback;
    }
  }

  if (!row) {
    throw new AppError('No tournament found. Please create a tournament first.', 404);
  }
  return mapTournament(row);
}

async function syncTournamentCompletion(tournamentId) {
  if (!tournamentId) return;
  const { data: t, error: tErr } = await supabase
    .from('tournaments')
    .select('id, total_teams, total_players, min_squad_size, max_squad_size, captains_completed_at, players_completed_at')
    .eq('id', tournamentId)
    .maybeSingle();
  if (tErr || !t) return;

  const [{ count: teamCount }, { count: playerCount }] = await Promise.all([
    supabase.from('teams').select('id', { count: 'exact', head: true }).eq('tournament_id', t.id),
    supabase.from('players').select('id', { count: 'exact', head: true }).eq('tournament_id', t.id),
  ]);

  const teams = Number(teamCount || 0);
  const players = Number(playerCount || 0);
  const totalTeams = Number(t.total_teams || 0);
  const totalPlayers = Number(t.total_players || 0);
  const perTeam = Number(t.max_squad_size || t.min_squad_size || 1);
  const minPlayersNeeded = totalTeams * perTeam;
  const nowIso = new Date().toISOString();

  const updates = {};
  if (totalTeams > 0 && teams >= totalTeams && !t.captains_completed_at) {
    updates.captains_completed_at = nowIso;
  } else if (teams < totalTeams && t.captains_completed_at) {
    updates.captains_completed_at = null;
  }

  if (totalPlayers > 0 && players >= totalPlayers && !t.players_completed_at) {
    updates.players_completed_at = nowIso;
  } else if (players < minPlayersNeeded && t.players_completed_at) {
    updates.players_completed_at = null;
  }

  if (Object.keys(updates).length > 0) {
    await supabase.from('tournaments').update(updates).eq('id', t.id);
  }
}

module.exports = { getActiveTournament, syncTournamentCompletion };
