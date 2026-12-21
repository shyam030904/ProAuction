const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const {
  supabase,
  mapTeam,
  mapPlayer,
  mapTournament,
  throwIfError,
} = require('../config/supabase');
const { authenticate, authorize } = require('../middleware/auth');
const { imageUpload } = require('../middleware/upload');
const { uploadImageBuffer } = require('../config/storage');
const { getActiveTournament, syncTournamentCompletion } = require('../utils/tournament');
const { getRolesForSport } = require('../constants/player');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

const createTeamSchema = z.object({
  name: z.string().trim().min(2),
  shortName: z.string().trim().min(2).max(6).optional().or(z.literal('')),
  color: z.string().optional().default('#0ea5e9'),
  ownerName: z.string().trim().min(2).optional().or(z.literal('')),
  ownerEmail: z.string().email().optional().or(z.literal('')),
  ownerPassword: z.string().min(6, 'Owner password must be at least 6 characters').optional().or(z.literal('')),
  captainRole: z.string().optional(),
  totalPurse: z.coerce.number().positive().optional(),
  logo: z.string().optional(),
  tournamentId: z.string().optional(),
});

const updateTeamSchema = z.object({
  name: z.string().trim().min(2).optional(),
  shortName: z.string().trim().min(2).max(6).optional().or(z.literal('')),
  color: z.string().optional(),
  ownerName: z.string().trim().min(2).optional().or(z.literal('')),
  ownerEmail: z.string().email().optional().or(z.literal('')),
  ownerPassword: z.string().min(6).optional().or(z.literal('')),
  captainRole: z.string().optional(),
  totalPurse: z.coerce.number().positive().optional(),
  logo: z.string().optional(),
});

function buildShortName(teamName) {
  const words = String(teamName || '')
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

// GET /api/teams (public)
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.query.tournamentId);
    const { data, error } = await supabase
      .from('teams')
      .select('*')
      .eq('tournament_id', tournament._id)
      .order('name', { ascending: true });
    throwIfError(error);
    res.json({ teams: (data || []).map(mapTeam), tournament });
  })
);

// GET /api/teams/:id (public) - team detail with squad and spent amount
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { data: teamRow, error } = await supabase
      .from('teams')
      .select('*, tournament:tournaments(*)')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(error);
    if (!teamRow) throw new AppError('Team not found', 404);

    const team = mapTeam(teamRow);
    if (teamRow.tournament) {
      team.tournamentId = mapTournament(teamRow.tournament);
    }

    const { data: squadRows, error: squadErr } = await supabase
      .from('players')
      .select('*')
      .eq('sold_to_team_id', team._id)
      .eq('status', 'sold')
      .order('sold_price', { ascending: false });
    throwIfError(squadErr);

    const squad = (squadRows || []).map(mapPlayer);
    const totalSpent = squad.reduce((sum, p) => sum + (Number(p.soldPrice) || 0), 0);

    res.json({
      team,
      squad,
      totalSpent,
    });
  })
);

// POST /api/teams (admin) - creates team + owner User login
router.post(
  '/',
  authenticate,
  authorize('admin'),
  imageUpload.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'captainPhoto', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const data = createTeamSchema.parse(req.body);
    const tournament = await getActiveTournament(data.tournamentId);

    const { count: currentTeamCount, error: countErr } = await supabase
      .from('teams')
      .select('id', { count: 'exact', head: true })
      .eq('tournament_id', tournament._id);
    throwIfError(countErr);
    if (Number(currentTeamCount || 0) >= Number(tournament.totalTeams || 8)) {
      throw new AppError('Captain registration is full', 409);
    }

    const ownerEmail = data.ownerEmail ? data.ownerEmail.toLowerCase().trim() : '';
    const hasOwnerLogin = Boolean(ownerEmail && data.ownerPassword);

    // Duplicate team name check within the same tournament
    const { data: existingTeams, error: dupNameErr } = await supabase
      .from('teams')
      .select('id, name')
      .eq('tournament_id', tournament._id);
    throwIfError(dupNameErr);
    const normalizedNewName = data.name.trim().toLowerCase();
    if ((existingTeams || []).some((t) => String(t.name).trim().toLowerCase() === normalizedNewName)) {
      throw new AppError('A team with this name is already registered in this tournament', 409);
    }

    if (hasOwnerLogin) {
      const { data: existingEmail, error: emailErr } = await supabase
        .from('users')
        .select('id')
        .eq('email', ownerEmail)
        .maybeSingle();
      throwIfError(emailErr);
      if (existingEmail) {
        throw new AppError('A user with this owner email already exists', 409);
      }
    }

    const logoFile = req.files?.logo?.[0] || req.file;
    const captainPhotoFile = req.files?.captainPhoto?.[0];

    let logoUrl = data.logo || '';
    if (logoFile) {
      logoUrl = await uploadImageBuffer(logoFile, 'tournament-auction/teams');
    }
    let captainPhotoUrl = req.body.captainPhoto || '';
    if (captainPhotoFile) {
      captainPhotoUrl = await uploadImageBuffer(captainPhotoFile, 'tournament-auction/captains');
    }

    const rawCaptainRole = String(req.body.captainRole || '').trim();
    const allowedRoles = getRolesForSport(tournament.sport);
    const matchedRole = allowedRoles.find((r) => r.toLowerCase() === rawCaptainRole.toLowerCase());
    if (!matchedRole) {
      throw new AppError('Invalid role for this sport', 400);
    }
    req.body.captainRole = matchedRole;

    const shortName = data.shortName
      ? data.shortName.toUpperCase().trim()
      : buildShortName(data.name);

    const totalPurse = data.totalPurse || tournament.teamPurse;
    const { data: teamRow, error: teamErr } = await supabase
      .from('teams')
      .insert({
        tournament_id: tournament._id,
        name: data.name.trim(),
        short_name: shortName,
        logo: logoUrl,
        captain_photo: captainPhotoUrl,
        captain_role: matchedRole,
        color: data.color || '#0ea5e9',
        owner_name: data.ownerName ? data.ownerName.trim() : '',
        owner_email: ownerEmail,
        owner_user_id: null,
        total_purse: totalPurse,
        remaining_purse: totalPurse,
        players_bought: 0,
      })
      .select('*')
      .single();
    throwIfError(teamErr);

    if (!hasOwnerLogin) {
      await syncTournamentCompletion(tournament._id);
      return res.status(201).json({ team: mapTeam(teamRow) });
    }

    const passwordHash = await bcrypt.hash(data.ownerPassword, 10);
    const { data: ownerUser, error: userErr } = await supabase
      .from('users')
      .insert({
        name: (data.ownerName || data.name).trim(),
        email: ownerEmail,
        password_hash: passwordHash,
        role: 'owner',
        team_id: teamRow.id,
      })
      .select('id')
      .single();

    if (userErr) {
      await supabase.from('teams').delete().eq('id', teamRow.id);
      throwIfError(userErr);
    }

    const { data: finalTeam, error: updErr } = await supabase
      .from('teams')
      .update({ owner_user_id: ownerUser.id })
      .eq('id', teamRow.id)
      .select('*')
      .single();
    throwIfError(updErr);

    await syncTournamentCompletion(tournament._id);
    res.status(201).json({ team: mapTeam(finalTeam) });
  })
);

// PUT /api/teams/:id (admin)
router.put(
  '/:id',
  authenticate,
  authorize('admin'),
  imageUpload.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'captainPhoto', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const { data: teamRow, error: findErr } = await supabase
      .from('teams')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!teamRow) throw new AppError('Team not found', 404);

    const data = updateTeamSchema.parse(req.body);
    const teamUpdates = {};

    const logoFile = req.files?.logo?.[0] || req.file;
    const captainPhotoFile = req.files?.captainPhoto?.[0];
    if (logoFile) {
      teamUpdates.logo = await uploadImageBuffer(logoFile, 'tournament-auction/teams');
    } else if (data.logo !== undefined) {
      teamUpdates.logo = data.logo;
    }
    if (captainPhotoFile) {
      teamUpdates.captain_photo = await uploadImageBuffer(captainPhotoFile, 'tournament-auction/captains');
    }

    if (data.name !== undefined) teamUpdates.name = data.name.trim();
    if (data.shortName) teamUpdates.short_name = data.shortName.toUpperCase().trim();
    if (data.color !== undefined) teamUpdates.color = data.color;
    if (data.ownerName !== undefined) teamUpdates.owner_name = data.ownerName.trim();
    if (data.captainRole !== undefined) {
      const tournament = await getActiveTournament(teamRow.tournament_id);
      const allowedRoles = getRolesForSport(tournament.sport);
      const matchedRole = allowedRoles.find(
        (r) => r.toLowerCase() === String(data.captainRole || '').trim().toLowerCase()
      );
      if (!matchedRole) {
        throw new AppError('Invalid role for this sport', 400);
      }
      teamUpdates.captain_role = matchedRole;
    }

    if (data.totalPurse !== undefined && data.totalPurse !== Number(teamRow.total_purse)) {
      const spent = Number(teamRow.total_purse) - Number(teamRow.remaining_purse);
      if (data.totalPurse < spent) {
        throw new AppError(`Total purse cannot be less than amount already spent (${spent})`, 400);
      }
      teamUpdates.total_purse = data.totalPurse;
      teamUpdates.remaining_purse = data.totalPurse - spent;
    }

    if (teamRow.owner_user_id) {
      const { data: ownerUser, error: userFindErr } = await supabase
        .from('users')
        .select('*')
        .eq('id', teamRow.owner_user_id)
        .maybeSingle();
      throwIfError(userFindErr);

      if (ownerUser) {
        const userUpdates = {};
        if (data.ownerName) userUpdates.name = data.ownerName.trim();
        if (data.ownerEmail && data.ownerEmail.toLowerCase().trim() !== ownerUser.email) {
          const nextEmail = data.ownerEmail.toLowerCase().trim();
          const { data: dup, error: dupErr } = await supabase
            .from('users')
            .select('id')
            .eq('email', nextEmail)
            .maybeSingle();
          throwIfError(dupErr);
          if (dup) throw new AppError('Owner email already in use', 409);
          userUpdates.email = nextEmail;
          teamUpdates.owner_email = nextEmail;
        }
        if (data.ownerPassword) {
          userUpdates.password_hash = await bcrypt.hash(data.ownerPassword, 10);
        }
        if (Object.keys(userUpdates).length > 0) {
          const { error: userUpdErr } = await supabase
            .from('users')
            .update(userUpdates)
            .eq('id', ownerUser.id);
          throwIfError(userUpdErr);
        }
      }
    }

    let updatedTeam = teamRow;
    if (Object.keys(teamUpdates).length > 0) {
      const { data: upd, error: updErr } = await supabase
        .from('teams')
        .update(teamUpdates)
        .eq('id', teamRow.id)
        .select('*')
        .single();
      throwIfError(updErr);
      updatedTeam = upd;
    }

    res.json({ team: mapTeam(updatedTeam) });
  })
);

// DELETE /api/teams/:id (admin)
router.delete(
  '/:id',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { data: teamRow, error: findErr } = await supabase
      .from('teams')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!teamRow) throw new AppError('Team not found', 404);

    if (Number(teamRow.players_bought) > 0) {
      throw new AppError('Cannot delete a team that has already bought players', 400);
    }

    if (teamRow.owner_user_id) {
      const { error: delUserErr } = await supabase
        .from('users')
        .delete()
        .eq('id', teamRow.owner_user_id);
      throwIfError(delUserErr);
    }

    const { error: delTeamErr } = await supabase.from('teams').delete().eq('id', teamRow.id);
    throwIfError(delTeamErr);

    await syncTournamentCompletion(teamRow.tournament_id);
    res.json({ message: 'Team deleted successfully' });
  })
);

module.exports = router;
