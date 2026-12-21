const express = require('express');
const { z } = require('zod');
const { supabase, mapPlayer, throwIfError } = require('../config/supabase');
const { getRolesForSport } = require('../constants/player');
const { syncTournamentCompletion } = require('../utils/tournament');
const { imageUpload } = require('../middleware/upload');
const { uploadImageBuffer } = require('../config/storage');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

const playerTokenSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters'),
  age: z.coerce.number().int().min(10, 'Age must be between 10 and 70').max(70, 'Age must be between 10 and 70'),
  role: z.string().trim().min(1, 'Role is required'),
});

async function loadTournamentForPlayerReg(token) {
  const { data: tournament, error: tErr } = await supabase
    .from('tournaments')
    .select('id, name, sport, total_players, base_price_categories, player_reg_open, player_reg_token')
    .eq('player_reg_token', token)
    .maybeSingle();
  throwIfError(tErr);
  if (!tournament) {
    throw new AppError('Invalid or expired player registration link', 404);
  }

  const { count, error: cErr } = await supabase
    .from('players')
    .select('id', { count: 'exact', head: true })
    .eq('tournament_id', tournament.id);
  throwIfError(cErr);

  const totalPlayers = tournament.total_players != null ? Number(tournament.total_players) : 80;
  const currentCount = Number(count || 0);
  const slotsLeft = Math.max(0, totalPlayers - currentCount);

  return {
    tournament,
    totalPlayers,
    slotsLeft,
    isOpen: tournament.player_reg_open !== false,
    roles: getRolesForSport(tournament.sport),
  };
}

// GET /api/public/player-register/:token (public)
router.get(
  '/player-register/:token',
  asyncHandler(async (req, res) => {
    const { tournament, roles, isOpen, slotsLeft } = await loadTournamentForPlayerReg(req.params.token);
    res.json({
      tournamentName: tournament.name,
      sport: tournament.sport,
      roles,
      open: isOpen,
      slotsLeft,
    });
  })
);

// POST /api/public/player-register/:token (public multipart form)
router.post(
  '/player-register/:token',
  imageUpload.single('photo'),
  asyncHandler(async (req, res) => {
    const { tournament, roles, isOpen, slotsLeft } = await loadTournamentForPlayerReg(req.params.token);

    if (!isOpen) {
      throw new AppError('Player registration is currently closed for this tournament', 403);
    }
    if (slotsLeft <= 0) {
      throw new AppError('Player registration is full', 409);
    }

    const data = playerTokenSchema.parse(req.body);
    const matchedRole = roles.find((r) => r.toLowerCase() === data.role.toLowerCase());
    if (!matchedRole) {
      throw new AppError('Invalid role for this sport', 400);
    }

    // Reject duplicate name + age inside the same tournament
    const { data: existingPlayers, error: dupErr } = await supabase
      .from('players')
      .select('id, name, age')
      .eq('tournament_id', tournament.id);
    throwIfError(dupErr);

    const normalizedName = data.name.toLowerCase();
    const isDuplicate = (existingPlayers || []).some(
      (p) => String(p.name).trim().toLowerCase() === normalizedName && Number(p.age) === data.age
    );
    if (isDuplicate) {
      throw new AppError('A player with this name and age is already registered in this tournament', 409);
    }

    if (!req.file) {
      throw new AppError('Player photo is required', 400);
    }
    const photoUrl = await uploadImageBuffer(req.file, 'tournament-auction/players');

    const cats = tournament.base_price_categories || [];
    const defaultCategory = cats[0]?.code ? String(cats[0].code).toUpperCase() : 'A';
    const defaultBasePrice = 2000;

    const { data: created, error: insErr } = await supabase
      .from('players')
      .insert({
        tournament_id: tournament.id,
        name: data.name,
        photo: photoUrl,
        role: matchedRole,
        age: data.age,
        area: '',
        phone: '',
        category: defaultCategory,
        base_price: defaultBasePrice,
        status: 'registered',
        notes: '',
      })
      .select('*')
      .single();
    throwIfError(insErr);

    await syncTournamentCompletion(tournament.id);
    res.status(201).json({
      message: 'Player registered successfully',
      player: mapPlayer(created),
    });
  })
);

module.exports = router;
