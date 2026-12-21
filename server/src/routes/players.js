const express = require('express');
const { z } = require('zod');
const { supabase, mapPlayer, throwIfError } = require('../config/supabase');
const { PLAYER_ROLES, PLAYER_STATUSES, getRolesForSport } = require('../constants/player');
const { authenticate, authorize } = require('../middleware/auth');
const { imageUpload } = require('../middleware/upload');
const { uploadImageBuffer } = require('../config/storage');
const { getActiveTournament, syncTournamentCompletion } = require('../utils/tournament');
const { normalizePhone } = require('../utils/excel');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

const registerSchema = z.object({
  name: z.string().min(2, 'Name is required'),
  role: z.string().min(1, 'Role is required'),
  age: z.coerce.number().int().min(10).max(70),
  area: z.string().min(2, 'Area/village is required'),
  phone: z.string().min(7, 'Valid phone is required'),
  category: z.string().min(1, 'Category is required'),
  basePrice: z.coerce.number().min(0).optional(),
  photo: z.string().optional(),
  tournamentId: z.string().optional(),
  notes: z.string().optional(),
  nationality: z.string().optional(),
  isOverseas: z.union([z.boolean(), z.string()]).optional(),
  battingStats: z.record(z.any()).optional(),
  bowlingStats: z.record(z.any()).optional(),
  recentPerformance: z.string().optional(),
  previousAuctionPrice: z.coerce.number().min(0).optional().nullable(),
  strengths: z.string().optional(),
  weaknesses: z.string().optional(),
});

const updateSchema = registerSchema.partial().extend({
  status: z.enum(PLAYER_STATUSES).optional(),
});

// GET /api/players (public read with search & filters)
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.query.tournamentId);

    let query = supabase
      .from('players')
      .select('*, sold_to_team:teams!players_sold_to_team_id_fkey(id, name, short_name, logo, color)')
      .eq('tournament_id', tournament._id)
      .order('created_at', { ascending: false });

    if (req.query.role) query = query.eq('role', req.query.role);
    if (req.query.category) query = query.eq('category', String(req.query.category).toUpperCase());
    if (req.query.status) query = query.eq('status', req.query.status);
    if (req.query.search) {
      const term = String(req.query.search).trim().replace(/[%_(),]/g, '');
      if (term) {
        query = query.or(`name.ilike.%${term}%,area.ilike.%${term}%,phone.ilike.%${term}%`);
      }
    }

    const { data, error } = await query;
    throwIfError(error);

    res.json({ players: (data || []).map(mapPlayer) });
  })
);

// POST /api/players/register (public registration form)
router.post(
  '/register',
  imageUpload.single('photo'),
  asyncHandler(async (req, res) => {
    const data = registerSchema.parse(req.body);
    const tournament = await getActiveTournament(data.tournamentId);

    const { count: currentPlayerCount, error: countErr } = await supabase
      .from('players')
      .select('id', { count: 'exact', head: true })
      .eq('tournament_id', tournament._id);
    throwIfError(countErr);
    if (Number(currentPlayerCount || 0) >= Number(tournament.totalPlayers || 80)) {
      throw new AppError('Player registration is full', 409);
    }

    const allowedRoles = getRolesForSport(tournament.sport);
    const matchedRole = allowedRoles.find(
      (r) => r.toLowerCase() === String(data.role || '').trim().toLowerCase()
    );
    if (!matchedRole) {
      throw new AppError('Invalid role for this sport', 400);
    }
    const finalRole = matchedRole;
    const phone = normalizePhone(data.phone);
    if (phone.length < 7 || phone.length > 15) {
      throw new AppError('Phone must contain 7 to 15 digits', 400);
    }

    const categoryCode = data.category.toUpperCase();
    const cat = tournament.basePriceCategories.find((c) => c.code.toUpperCase() === categoryCode);
    if (!cat) {
      throw new AppError(`Invalid category "${categoryCode}"`, 400);
    }

    const { data: dup, error: dupErr } = await supabase
      .from('players')
      .select('id')
      .eq('tournament_id', tournament._id)
      .eq('phone', phone)
      .maybeSingle();
    throwIfError(dupErr);
    if (dup) {
      throw new AppError('A player with this phone number is already registered', 409);
    }

    let photoUrl = data.photo || '';
    if (req.file) {
      photoUrl = await uploadImageBuffer(req.file, 'tournament-auction/players');
    }
    if (!photoUrl) {
      throw new AppError('Player photo is required', 400);
    }

    const { data: created, error: createErr } = await supabase
      .from('players')
      .insert({
        tournament_id: tournament._id,
        name: data.name.trim(),
        photo: photoUrl,
        role: finalRole,
        age: data.age,
        area: data.area.trim(),
        phone,
        category: categoryCode,
        base_price: data.basePrice ?? cat.price,
        status: 'registered',
        notes: data.notes || '',
      })
      .select('*')
      .single();
    throwIfError(createErr);

    await syncTournamentCompletion(tournament._id);
    res.status(201).json({ player: mapPlayer(created) });
  })
);

// PUT /api/players/:id (admin)
router.put(
  '/:id',
  authenticate,
  authorize('admin'),
  imageUpload.single('photo'),
  asyncHandler(async (req, res) => {
    const { data: player, error: findErr } = await supabase
      .from('players')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!player) throw new AppError('Player not found', 404);

    const data = updateSchema.parse(req.body);
    const updates = {};

    if (req.file) {
      updates.photo = await uploadImageBuffer(req.file, 'tournament-auction/players');
    } else if (data.photo !== undefined) {
      updates.photo = data.photo;
    }

    if (data.name !== undefined) updates.name = data.name.trim();
    if (data.role !== undefined) {
      const tournament = await getActiveTournament(player.tournament_id);
      const allowedRoles = getRolesForSport(tournament.sport);
      const matchedRole = allowedRoles.find(
        (r) => r.toLowerCase() === String(data.role || '').trim().toLowerCase()
      );
      if (!matchedRole) {
        throw new AppError('Invalid role for this sport', 400);
      }
      updates.role = matchedRole;
    }
    if (data.age !== undefined) updates.age = data.age;
    if (data.area !== undefined) updates.area = data.area.trim();
    if (data.phone !== undefined) updates.phone = normalizePhone(data.phone);
    if (data.category !== undefined) updates.category = data.category.toUpperCase();
    if (data.basePrice !== undefined) updates.base_price = data.basePrice;
    if (data.status !== undefined) updates.status = data.status;
    if (data.notes !== undefined) updates.notes = data.notes;

    let updated = player;
    if (Object.keys(updates).length > 0) {
      const { data: upd, error: updErr } = await supabase
        .from('players')
        .update(updates)
        .eq('id', player.id)
        .select('*')
        .single();
      throwIfError(updErr);
      updated = upd;
    }

    res.json({ player: mapPlayer(updated) });
  })
);

// PATCH /api/players/:id/status (admin) - approve / reject / reset to approved
router.patch(
  '/:id/status',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { status } = z.object({ status: z.enum(PLAYER_STATUSES) }).parse(req.body);
    const { data: updated, error } = await supabase
      .from('players')
      .update({ status })
      .eq('id', req.params.id)
      .select('*')
      .maybeSingle();
    throwIfError(error);
    if (!updated) throw new AppError('Player not found', 404);

    res.json({ player: mapPlayer(updated) });
  })
);

// DELETE /api/players/:id (admin)
router.delete(
  '/:id',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { data: player, error: findErr } = await supabase
      .from('players')
      .select('id, status, tournament_id')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!player) throw new AppError('Player not found', 404);
    if (player.status === 'sold') {
      throw new AppError('Cannot delete a sold player', 400);
    }

    const { error: delErr } = await supabase.from('players').delete().eq('id', player.id);
    throwIfError(delErr);

    await syncTournamentCompletion(player.tournament_id);
    res.json({ message: 'Player deleted' });
  })
);

module.exports = router;
