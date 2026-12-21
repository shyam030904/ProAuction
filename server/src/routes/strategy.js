const express = require('express');
const { z } = require('zod');
const { supabase, mapTeam, mapTournament, throwIfError } = require('../config/supabase');
const { authenticate, authorize } = require('../middleware/auth');
const { getMaxAllowedBid } = require('../utils/bidding');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

const noteSchema = z.object({
  playerId: z.string().uuid('Valid playerId is required'),
  isShortlisted: z.boolean().optional(),
  notes: z.string().max(1000).optional(),
  maxCeiling: z.coerce.number().min(0).optional().nullable(),
});

async function assertCaptainTeamInTournament(user, tournamentId) {
  if (!user.teamId) {
    throw new AppError('Only a team captain can access private team strategy', 403);
  }
  const { data: teamRow, error } = await supabase
    .from('teams')
    .select('*')
    .eq('id', user.teamId)
    .eq('tournament_id', tournamentId)
    .maybeSingle();
  throwIfError(error);
  if (!teamRow) {
    throw new AppError('You cannot access strategy for another tournament', 403);
  }
  return mapTeam(teamRow);
}

// GET /api/strategy/:tournamentId (captain only — strictly private to their team)
router.get(
  '/:tournamentId',
  authenticate,
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const { tournamentId } = req.params;
    const team = await assertCaptainTeamInTournament(req.user, tournamentId);

    const [tRes, squadRes, notesRes] = await Promise.all([
      supabase.from('tournaments').select('*').eq('id', tournamentId).single(),
      supabase
        .from('players')
        .select('id, name, role, is_overseas, sold_price')
        .eq('tournament_id', tournamentId)
        .eq('sold_to_team_id', team.id)
        .eq('status', 'sold'),
      supabase
        .from('team_strategy_notes')
        .select('*')
        .eq('tournament_id', tournamentId)
        .eq('team_id', team.id),
    ]);
    throwIfError(tRes.error);
    throwIfError(squadRes.error);
    throwIfError(notesRes.error);

    const tournament = mapTournament(tRes.data);
    const squad = squadRes.data || [];
    const maxSquad = Number(tournament.maxSquadSize || 12);
    const minSquad = Number(tournament.minSquadSize || 5);

    const roleCounts = {};
    const budgetByRole = {};
    let overseasCount = 0;
    for (const p of squad) {
      roleCounts[p.role] = (roleCounts[p.role] || 0) + 1;
      budgetByRole[p.role] = (budgetByRole[p.role] || 0) + Number(p.sold_price || 0);
      if (p.is_overseas) overseasCount += 1;
    }

    const reqs = tournament.roleRequirements || {};
    const roleGaps = [];
    for (const roleName of ['Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper']) {
      const target = tournament.roleRequirementsEnabled ? Number(reqs[roleName] || 0) : 0;
      const current = roleCounts[roleName] || 0;
      if (target > current) {
        roleGaps.push({ role: roleName, needed: target - current, current, target });
      }
    }

    const slotsRemaining = Math.max(0, maxSquad - squad.length);
    const maxSafeBid = getMaxAllowedBid(team, tournament);
    const suggestedCeiling =
      slotsRemaining > 0
        ? Math.min(maxSafeBid, Math.round((Number(team.remainingPurse) / slotsRemaining) * 1.6))
        : 0;

    // Simple 0-100 squad strength meter based on squad completion + role coverage
    const completionScore = Math.min(60, Math.round((squad.length / Math.max(1, minSquad)) * 60));
    const uniqueRoles = Object.keys(roleCounts).length;
    const balanceScore = Math.min(40, uniqueRoles * 10);
    const squadStrength = Math.min(100, completionScore + balanceScore);

    res.json({
      teamId: team.id,
      squadStrength,
      slotsRemaining,
      overseasCount,
      maxSafeBid,
      suggestedCeiling,
      roleCounts,
      budgetByRole,
      roleGaps,
      notes: notesRes.data || [],
    });
  })
);

// PUT /api/strategy/:tournamentId/note (captain only)
router.put(
  '/:tournamentId/note',
  authenticate,
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const { tournamentId } = req.params;
    const team = await assertCaptainTeamInTournament(req.user, tournamentId);
    const body = noteSchema.parse(req.body || {});

    const { data, error } = await supabase
      .from('team_strategy_notes')
      .upsert(
        {
          tournament_id: tournamentId,
          team_id: team.id,
          player_id: body.playerId,
          is_shortlisted: body.isShortlisted ?? false,
          notes: body.notes ?? '',
          max_ceiling: body.maxCeiling ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tournament_id,team_id,player_id' }
      )
      .select('*')
      .single();
    throwIfError(error);

    res.json({ note: data });
  })
);

module.exports = router;
