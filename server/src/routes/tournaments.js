const crypto = require('crypto');
const express = require('express');
const { z } = require('zod');
const { supabase, mapTournament, throwIfError } = require('../config/supabase');
const { authenticate, authorize } = require('../middleware/auth');
const { imageUpload } = require('../middleware/upload');
const { uploadImageBuffer } = require('../config/storage');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

const categorySchema = z.object({
  code: z.string().min(1).max(4),
  label: z.string().optional().default(''),
  price: z.coerce.number().min(0),
});

const slabSchema = z.object({
  upTo: z.union([z.coerce.number().positive(), z.null()]).optional().default(null),
  increment: z.coerce.number().positive(),
});

const tournamentBodySchema = z.object({
  name: z.string().min(2),
  sport: z.string().min(2).default('Cricket'),
  date: z.string().optional(),
  venue: z.string().optional(),
  totalTeams: z.coerce.number().int().min(1).optional(),
  totalPlayers: z.coerce.number().int().min(1).optional(),
  teamPurse: z.coerce.number().positive().default(100000),
  minSquadSize: z.coerce.number().int().min(1).default(5),
  maxSquadSize: z.coerce.number().int().min(1).default(12),
  bidTimerSeconds: z.coerce.number().int().min(5).max(300).default(20),
  basePriceCategories: z.array(categorySchema).min(1).optional(),
  incrementSlabs: z.array(slabSchema).min(1).optional(),
  defaultBasePrice: z.coerce.number().min(0).optional(),
  overseasLimitEnabled: z.boolean().optional(),
  maxOverseasPerTeam: z.coerce.number().int().min(0).max(25).optional(),
  roleRequirementsEnabled: z.boolean().optional(),
  roleRequirements: z.record(z.coerce.number().int().min(0)).optional(),
  autoBidEnabled: z.boolean().optional(),
  bidExtensionWindowSec: z.coerce.number().int().min(0).max(60).optional(),
  bidExtensionAddSec: z.coerce.number().int().min(0).max(60).optional(),
  logo: z.string().optional(),
  isActive: z.boolean().optional(),
});

function parseTournamentPayload(body) {
  const parsed = { ...body };
  if (typeof parsed.basePriceCategories === 'string') {
    parsed.basePriceCategories = JSON.parse(parsed.basePriceCategories);
  }
  if (typeof parsed.incrementSlabs === 'string') {
    parsed.incrementSlabs = JSON.parse(parsed.incrementSlabs);
  }
  if (typeof parsed.roleRequirements === 'string') {
    parsed.roleRequirements = JSON.parse(parsed.roleRequirements);
  }
  if (typeof parsed.isActive === 'string') {
    parsed.isActive = parsed.isActive === 'true';
  }
  if (typeof parsed.overseasLimitEnabled === 'string') {
    parsed.overseasLimitEnabled = parsed.overseasLimitEnabled === 'true';
  }
  if (typeof parsed.roleRequirementsEnabled === 'string') {
    parsed.roleRequirementsEnabled = parsed.roleRequirementsEnabled === 'true';
  }
  if (typeof parsed.autoBidEnabled === 'string') {
    parsed.autoBidEnabled = parsed.autoBidEnabled === 'true';
  }
  return tournamentBodySchema.parse(parsed);
}

// GET /api/tournaments/active (public)
router.get(
  '/active',
  asyncHandler(async (_req, res) => {
    let { data: row, error } = await supabase
      .from('tournaments')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    throwIfError(error);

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

    if (!row) {
      return res.json({ tournament: null, stats: null });
    }

    const [
      { count: teamCount, error: teamErr },
      { data: playerRows, error: playerErr },
      { data: auctionStateRow, error: stateErr },
    ] = await Promise.all([
      supabase
        .from('teams')
        .select('id', { count: 'exact', head: true })
        .eq('tournament_id', row.id),
      supabase.from('players').select('status').eq('tournament_id', row.id),
      supabase
        .from('auction_states')
        .select('status')
        .eq('tournament_id', row.id)
        .maybeSingle(),
    ]);
    throwIfError(teamErr);
    throwIfError(playerErr);
    throwIfError(stateErr);

    const counts = { registered: 0, approved: 0, 'in-auction': 0, sold: 0, unsold: 0 };
    for (const p of playerRows || []) {
      if (counts[p.status] !== undefined) counts[p.status] += 1;
    }

    res.json({
      tournament: mapTournament(row),
      stats: {
        teams: teamCount || 0,
        playersTotal: (playerRows || []).length,
        auctionStatus: auctionStateRow?.status || 'idle',
        ...counts,
      },
    });
  })
);

// GET /api/tournaments (public)
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabase
      .from('tournaments')
      .select('*')
      .order('created_at', { ascending: false });
    throwIfError(error);

    const rows = data || [];
    if (rows.length === 0) {
      return res.json({ tournaments: [] });
    }

    const ids = rows.map((r) => r.id);
    const [teamsRes, playersRes, statesRes] = await Promise.all([
      supabase.from('teams').select('tournament_id').in('tournament_id', ids),
      supabase.from('players').select('tournament_id').in('tournament_id', ids),
      supabase.from('auction_states').select('tournament_id, status').in('tournament_id', ids),
    ]);
    throwIfError(teamsRes.error);
    throwIfError(playersRes.error);
    throwIfError(statesRes.error);

    const teamCounts = new Map();
    for (const r of teamsRes.data || []) {
      teamCounts.set(r.tournament_id, (teamCounts.get(r.tournament_id) || 0) + 1);
    }
    const playerCounts = new Map();
    for (const r of playersRes.data || []) {
      playerCounts.set(r.tournament_id, (playerCounts.get(r.tournament_id) || 0) + 1);
    }
    const auctionStatuses = new Map();
    for (const r of statesRes.data || []) {
      auctionStatuses.set(r.tournament_id, r.status);
    }

    const tournaments = rows.map((row) => ({
      ...mapTournament(row),
      captainsCount: teamCounts.get(row.id) || 0,
      playersCount: playerCounts.get(row.id) || 0,
      auctionStatus: auctionStatuses.get(row.id) || 'idle',
    }));

    res.json({ tournaments });
  })
);

// POST /api/tournaments (admin)
router.post(
  '/',
  authenticate,
  authorize('admin'),
  imageUpload.single('logo'),
  asyncHandler(async (req, res) => {
    const data = parseTournamentPayload(req.body);
    if (data.minSquadSize > data.maxSquadSize) {
      throw new AppError('Minimum squad size cannot exceed maximum squad size', 400);
    }

    let logoUrl = data.logo || '';
    if (req.file) {
      logoUrl = await uploadImageBuffer(req.file, 'tournament-auction/logos');
    }

    const makeActive = data.isActive !== false;
    if (makeActive) {
      const { error: deactErr } = await supabase
        .from('tournaments')
        .update({ is_active: false })
        .neq('id', '00000000-0000-0000-0000-000000000000');
      throwIfError(deactErr);
    }

    const insertRow = {
      name: data.name.trim(),
      sport: data.sport.trim(),
      logo: logoUrl,
      date: data.date ? new Date(data.date).toISOString() : new Date().toISOString(),
      venue: data.venue?.trim() || 'TBD',
      team_purse: data.teamPurse,
      min_squad_size: data.minSquadSize,
      max_squad_size: data.maxSquadSize,
      bid_timer_seconds: data.bidTimerSeconds,
      is_active: makeActive,
    };
    if (data.totalTeams !== undefined) insertRow.total_teams = data.totalTeams;
    if (data.totalPlayers !== undefined) insertRow.total_players = data.totalPlayers;
    if (data.basePriceCategories) {
      insertRow.base_price_categories = data.basePriceCategories.map((c) => ({
        code: c.code.toUpperCase(),
        label: c.label || '',
        price: Number(c.price),
      }));
    }
    if (data.incrementSlabs) {
      insertRow.increment_slabs = data.incrementSlabs;
    }
    if (data.defaultBasePrice !== undefined) insertRow.default_base_price = data.defaultBasePrice;
    if (data.overseasLimitEnabled !== undefined) insertRow.overseas_limit_enabled = data.overseasLimitEnabled;
    if (data.maxOverseasPerTeam !== undefined) insertRow.max_overseas_per_team = data.maxOverseasPerTeam;
    if (data.roleRequirementsEnabled !== undefined) insertRow.role_requirements_enabled = data.roleRequirementsEnabled;
    if (data.roleRequirements !== undefined) insertRow.role_requirements = data.roleRequirements;
    if (data.autoBidEnabled !== undefined) insertRow.auto_bid_enabled = data.autoBidEnabled;
    if (data.bidExtensionWindowSec !== undefined) insertRow.bid_extension_window_sec = data.bidExtensionWindowSec;
    if (data.bidExtensionAddSec !== undefined) insertRow.bid_extension_add_sec = data.bidExtensionAddSec;

    const { data: created, error: createErr } = await supabase
      .from('tournaments')
      .insert(insertRow)
      .select('*')
      .single();
    throwIfError(createErr);

    const { error: stateErr } = await supabase
      .from('auction_states')
      .upsert(
        { tournament_id: created.id, status: 'idle' },
        { onConflict: 'tournament_id', ignoreDuplicates: true }
      );
    throwIfError(stateErr);

    res.status(201).json({ tournament: mapTournament(created) });
  })
);

// PUT /api/tournaments/:id (admin)
router.put(
  '/:id',
  authenticate,
  authorize('admin'),
  imageUpload.single('logo'),
  asyncHandler(async (req, res) => {
    const { data: existing, error: findErr } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!existing) throw new AppError('Tournament not found', 404);

    const data = parseTournamentPayload(req.body);
    if (data.minSquadSize > data.maxSquadSize) {
      throw new AppError('Minimum squad size cannot exceed maximum squad size', 400);
    }

    let logoUrl = data.logo !== undefined ? data.logo : existing.logo;
    if (req.file) {
      logoUrl = await uploadImageBuffer(req.file, 'tournament-auction/logos');
    }

    if (data.isActive) {
      const { error: deactErr } = await supabase
        .from('tournaments')
        .update({ is_active: false })
        .neq('id', existing.id);
      throwIfError(deactErr);
    }

    const updates = {
      name: data.name.trim(),
      sport: data.sport.trim(),
      logo: logoUrl,
      date: data.date ? new Date(data.date).toISOString() : existing.date,
      venue: data.venue?.trim() || existing.venue || 'TBD',
      team_purse: data.teamPurse,
      min_squad_size: data.minSquadSize,
      max_squad_size: data.maxSquadSize,
      bid_timer_seconds: data.bidTimerSeconds,
    };
    if (data.isActive !== undefined) updates.is_active = data.isActive;
    if (data.totalTeams !== undefined) updates.total_teams = data.totalTeams;
    if (data.totalPlayers !== undefined) updates.total_players = data.totalPlayers;
    if (data.basePriceCategories) {
      updates.base_price_categories = data.basePriceCategories.map((c) => ({
        code: c.code.toUpperCase(),
        label: c.label || '',
        price: Number(c.price),
      }));
    }
    if (data.defaultBasePrice !== undefined) updates.default_base_price = data.defaultBasePrice;
    if (data.overseasLimitEnabled !== undefined) updates.overseas_limit_enabled = data.overseasLimitEnabled;
    if (data.maxOverseasPerTeam !== undefined) updates.max_overseas_per_team = data.maxOverseasPerTeam;
    if (data.roleRequirementsEnabled !== undefined) updates.role_requirements_enabled = data.roleRequirementsEnabled;
    if (data.roleRequirements !== undefined) updates.role_requirements = data.roleRequirements;
    if (data.autoBidEnabled !== undefined) updates.auto_bid_enabled = data.autoBidEnabled;
    if (data.bidExtensionWindowSec !== undefined) updates.bid_extension_window_sec = data.bidExtensionWindowSec;
    if (data.bidExtensionAddSec !== undefined) updates.bid_extension_add_sec = data.bidExtensionAddSec;
    if (data.incrementSlabs) updates.increment_slabs = data.incrementSlabs;

    const { data: updated, error: updErr } = await supabase
      .from('tournaments')
      .update(updates)
      .eq('id', existing.id)
      .select('*')
      .single();

    if (updErr && /column/i.test(updErr.message || '')) {
      const mapped = mapTournament(existing);
      if (step === 'captains') mapped.captainsCompletedAt = nowIso;
      if (step === 'players') mapped.playersCompletedAt = nowIso;
      return res.json({ tournament: mapped });
    }
    throwIfError(updErr);

    res.json({ tournament: mapTournament(updated) });
  })
);

// POST /api/tournaments/:id/captain-link (admin) - returns or generates shareable captain registration link
router.post(
  '/:id/captain-link',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { data: existing, error: findErr } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!existing) throw new AppError('Tournament not found', 404);

    let token = existing.captain_reg_token;
    let updated = existing;

    if (!token) {
      token = crypto.randomBytes(16).toString('hex');
      const { data: upd, error: updErr } = await supabase
        .from('tournaments')
        .update({
          captain_reg_token: token,
          captain_reg_open: existing.captain_reg_open !== false,
        })
        .eq('id', existing.id)
        .select('*')
        .single();
      throwIfError(updErr);
      updated = upd;
    }

    res.json({
      token,
      open: updated.captain_reg_open !== false,
      link: `/captain-register/${token}`,
      tournament: mapTournament(updated),
    });
  })
);

// PATCH /api/tournaments/:id/captain-link (admin) - open or close captain registration link
router.patch(
  '/:id/captain-link',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const bodySchema = z.object({ open: z.boolean() });
    const { open } = bodySchema.parse(req.body);

    const { data: existing, error: findErr } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!existing) throw new AppError('Tournament not found', 404);

    const token = existing.captain_reg_token || crypto.randomBytes(16).toString('hex');
    const { data: updated, error: updErr } = await supabase
      .from('tournaments')
      .update({
        captain_reg_token: token,
        captain_reg_open: open,
      })
      .eq('id', existing.id)
      .select('*')
      .single();
    throwIfError(updErr);

    res.json({
      token,
      open: updated.captain_reg_open !== false,
      link: `/captain-register/${token}`,
      tournament: mapTournament(updated),
    });
  })
);

// POST /api/tournaments/:id/player-link (admin) - returns or generates shareable player registration link
router.post(
  '/:id/player-link',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { data: existing, error: findErr } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!existing) throw new AppError('Tournament not found', 404);

    let token = existing.player_reg_token;
    let updated = existing;

    if (!token) {
      token = crypto.randomBytes(16).toString('hex');
      const { data: upd, error: updErr } = await supabase
        .from('tournaments')
        .update({
          player_reg_token: token,
          player_reg_open: existing.player_reg_open !== false,
        })
        .eq('id', existing.id)
        .select('*')
        .single();
      throwIfError(updErr);
      updated = upd;
    }

    res.json({
      token,
      open: updated.player_reg_open !== false,
      link: `/player-register/${token}`,
      tournament: mapTournament(updated),
    });
  })
);

// PATCH /api/tournaments/:id/player-link (admin) - open or close player registration link
router.patch(
  '/:id/player-link',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const bodySchema = z.object({ open: z.boolean() });
    const { open } = bodySchema.parse(req.body);

    const { data: existing, error: findErr } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!existing) throw new AppError('Tournament not found', 404);

    const token = existing.player_reg_token || crypto.randomBytes(16).toString('hex');
    const { data: updated, error: updErr } = await supabase
      .from('tournaments')
      .update({
        player_reg_token: token,
        player_reg_open: open,
      })
      .eq('id', existing.id)
      .select('*')
      .single();
    throwIfError(updErr);

    res.json({
      token,
      open: updated.player_reg_open !== false,
      link: `/player-register/${token}`,
      tournament: mapTournament(updated),
    });
  })
);

// PATCH /api/tournaments/:id/limits (admin) - edit total_teams or total_players limit
router.patch(
  '/:id/limits',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      totalTeams: z.coerce.number().int().min(1).optional(),
      totalPlayers: z.coerce.number().int().min(1).optional(),
    });
    const body = schema.parse(req.body);

    const { data: existing, error: findErr } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!existing) throw new AppError('Tournament not found', 404);

    const updates = {};
    if (body.totalTeams !== undefined) {
      const { count, error: cErr } = await supabase
        .from('teams')
        .select('id', { count: 'exact', head: true })
        .eq('tournament_id', existing.id);
      throwIfError(cErr);
      if (body.totalTeams < Number(count || 0)) {
        throw new AppError('Delete some captains first', 400);
      }
      updates.total_teams = body.totalTeams;
    }

    if (body.totalPlayers !== undefined) {
      const { count, error: cErr } = await supabase
        .from('players')
        .select('id', { count: 'exact', head: true })
        .eq('tournament_id', existing.id);
      throwIfError(cErr);
      if (body.totalPlayers < Number(count || 0)) {
        throw new AppError('Delete some players first', 400);
      }
      updates.total_players = body.totalPlayers;
    }

    let updated = existing;
    if (Object.keys(updates).length > 0) {
      const { data: upd, error: updErr } = await supabase
        .from('tournaments')
        .update(updates)
        .eq('id', existing.id)
        .select('*')
        .single();
      throwIfError(updErr);
      updated = upd;
    }

    res.json({ tournament: mapTournament(updated) });
  })
);

// PATCH /api/tournaments/:id/complete-step (admin) - mark captains or players step complete
router.patch(
  '/:id/complete-step',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const schema = z.object({ step: z.enum(['captains', 'players']) });
    const { step } = schema.parse(req.body);

    const { data: existing, error: findErr } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!existing) throw new AppError('Tournament not found', 404);

    const nowIso = new Date().toISOString();
    const updates = {};

    if (step === 'captains') {
      const { count, error: cErr } = await supabase
        .from('teams')
        .select('id', { count: 'exact', head: true })
        .eq('tournament_id', existing.id);
      throwIfError(cErr);
      const currentCount = Number(count || 0);
      const totalTeams = Number(existing.total_teams || 0);
      if (currentCount < totalTeams) {
        throw new AppError(
          `You need at least ${totalTeams} captains to mark as complete (you have ${currentCount})`,
          400
        );
      }
      updates.captains_completed_at = nowIso;
    }

    if (step === 'players') {
      const { count, error: cErr } = await supabase
        .from('players')
        .select('id', { count: 'exact', head: true })
        .eq('tournament_id', existing.id);
      throwIfError(cErr);
      const currentCount = Number(count || 0);
      const totalTeams = Number(existing.total_teams || 0);
      const perTeam = Number(existing.max_squad_size || existing.min_squad_size || 1);
      const minNeeded = totalTeams * perTeam;
      if (currentCount < minNeeded) {
        throw new AppError(
          `You need at least ${minNeeded} players to fill all teams (you have ${currentCount})`,
          400
        );
      }
      updates.players_completed_at = nowIso;
    }

    const { data: updated, error: updErr } = await supabase
      .from('tournaments')
      .update(updates)
      .eq('id', existing.id)
      .select('*')
      .single();

    if (updErr && /column/i.test(updErr.message || '')) {
      const mapped = mapTournament(existing);
      if (step === 'captains') mapped.captainsCompletedAt = nowIso;
      if (step === 'players') mapped.playersCompletedAt = nowIso;
      return res.json({ tournament: mapped });
    }
    throwIfError(updErr);

    res.json({ tournament: mapTournament(updated) });
  })
);

// POST /api/tournaments/:id/activate (admin) - set a tournament as active
router.post(
  '/:id/activate',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { data: existing, error: findErr } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!existing) throw new AppError('Tournament not found', 404);

    const { error: deactErr } = await supabase
      .from('tournaments')
      .update({ is_active: false })
      .neq('id', existing.id);
    throwIfError(deactErr);

    const { data: updated, error: actErr } = await supabase
      .from('tournaments')
      .update({ is_active: true })
      .eq('id', existing.id)
      .select('*')
      .single();
    throwIfError(actErr);

    res.json({ tournament: mapTournament(updated) });
  })
);

// DELETE /api/tournaments/:id (admin) - delete a tournament and all its related rows
router.delete(
  '/:id',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { data: existing, error: findErr } = await supabase
      .from('tournaments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!existing) throw new AppError('Tournament not found', 404);

    for (const table of ['bids', 'auction_states', 'invite_links', 'players', 'teams']) {
      const { error } = await supabase.from(table).delete().eq('tournament_id', existing.id);
      throwIfError(error);
    }

    const { error: delErr } = await supabase.from('tournaments').delete().eq('id', existing.id);
    throwIfError(delErr);

    if (existing.is_active) {
      const { data: latest, error: latestErr } = await supabase
        .from('tournaments')
        .select('id')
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

    res.json({ message: 'Tournament deleted' });
  })
);

module.exports = router;
