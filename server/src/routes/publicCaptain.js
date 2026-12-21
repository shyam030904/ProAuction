const express = require('express');
const { z } = require('zod');
const { supabase, mapTeam, throwIfError } = require('../config/supabase');
const { getRolesForSport } = require('../constants/player');
const { syncTournamentCompletion } = require('../utils/tournament');
const { imageUpload } = require('../middleware/upload');
const { uploadImageBuffer } = require('../config/storage');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

const registerCaptainSchema = z.object({
  captainName: z.string().trim().min(2, 'Captain name must be at least 2 characters'),
  captainRole: z.string().trim().min(2, 'Captain role is required'),
  teamName: z.string().trim().min(2, 'Team name must be at least 2 characters'),
});

function buildShortName(teamName) {
  const words = teamName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    const initials = words.map((w) => w[0]).join('').slice(0, 6);
    if (initials.length >= 2) return initials;
  }
  const compact = words.join('').slice(0, 4);
  return compact.length >= 2 ? compact : 'TEAM';
}

async function loadTournamentAndSlots(token) {
  const { data: tournament, error: tErr } = await supabase
    .from('tournaments')
    .select('id, name, sport, total_teams, team_purse, captain_reg_open, captain_reg_token')
    .eq('captain_reg_token', token)
    .maybeSingle();
  throwIfError(tErr);
  if (!tournament) {
    throw new AppError('Invalid or expired captain registration link', 404);
  }

  const { count, error: cErr } = await supabase
    .from('teams')
    .select('id', { count: 'exact', head: true })
    .eq('tournament_id', tournament.id);
  throwIfError(cErr);

  const totalTeams = tournament.total_teams != null ? Number(tournament.total_teams) : 8;
  const currentCount = Number(count || 0);
  const slotsLeft = Math.max(0, totalTeams - currentCount);

  return {
    tournament,
    totalTeams,
    slotsLeft,
    isOpen: tournament.captain_reg_open !== false,
  };
}

// GET /api/public/captain-register/:token (public)
router.get(
  '/captain-register/:token',
  asyncHandler(async (req, res) => {
    const { tournament, isOpen, slotsLeft } = await loadTournamentAndSlots(req.params.token);
    res.json({
      tournamentName: tournament.name,
      sport: tournament.sport,
      open: isOpen,
      slotsLeft,
    });
  })
);

// POST /api/public/captain-register/:token (public multipart form)
router.post(
  '/captain-register/:token',
  imageUpload.fields([
    { name: 'captainPhoto', maxCount: 1 },
    { name: 'teamLogo', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const { tournament, isOpen, slotsLeft } = await loadTournamentAndSlots(req.params.token);

    if (!isOpen) {
      throw new AppError('Captain registration is currently closed for this tournament', 403);
    }
    if (slotsLeft <= 0) {
      throw new AppError('Captain registration is full', 409);
    }

    const data = registerCaptainSchema.parse(req.body);
    const allowedRoles = getRolesForSport(tournament.sport);
    const matchedRole = allowedRoles.find(
      (r) => r.toLowerCase() === data.captainRole.trim().toLowerCase()
    );
    if (!matchedRole) {
      throw new AppError('Invalid role for this sport', 400);
    }

    const captainPhotoFile = req.files?.captainPhoto?.[0];
    const teamLogoFile = req.files?.teamLogo?.[0];

    if (!captainPhotoFile) {
      throw new AppError('Captain photo is required', 400);
    }
    if (!teamLogoFile) {
      throw new AppError('Team logo is required', 400);
    }

    // Reject duplicate team name inside the same tournament (case-insensitive)
    const { data: existingTeams, error: dupErr } = await supabase
      .from('teams')
      .select('id, name')
      .eq('tournament_id', tournament.id);
    throwIfError(dupErr);

    const normalizedNewName = data.teamName.toLowerCase();
    if ((existingTeams || []).some((t) => String(t.name).trim().toLowerCase() === normalizedNewName)) {
      throw new AppError('A team with this name is already registered in this tournament', 409);
    }

    const [captainPhotoUrl, teamLogoUrl] = await Promise.all([
      uploadImageBuffer(captainPhotoFile, 'tournament-auction/captains'),
      uploadImageBuffer(teamLogoFile, 'tournament-auction/teams'),
    ]);

    const teamPurse = Number(tournament.team_purse) || 100000;
    const { data: created, error: insErr } = await supabase
      .from('teams')
      .insert({
        tournament_id: tournament.id,
        name: data.teamName,
        short_name: buildShortName(data.teamName),
        logo: teamLogoUrl,
        color: '#0B1220',
        owner_name: data.captainName,
        owner_email: '',
        owner_user_id: null,
        captain_photo: captainPhotoUrl,
        captain_role: matchedRole,
        registered_via_link: true,
        total_purse: teamPurse,
        remaining_purse: teamPurse,
        players_bought: 0,
      })
      .select('*')
      .single();
    throwIfError(insErr);

    await syncTournamentCompletion(tournament.id);
    res.status(201).json({
      message: 'Team registered successfully',
      team: mapTeam(created),
    });
  })
);

module.exports = router;
