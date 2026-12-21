// Disabled for now, not linked in the UI
const express = require('express');
const bcrypt = require('bcryptjs');
const { supabase, mapPlayer, mapTeam, throwIfError } = require('../config/supabase');
const { authenticate, authorize } = require('../middleware/auth');
const { excelUpload } = require('../middleware/upload');
const { getActiveTournament } = require('../utils/tournament');
const {
  PLAYER_TEMPLATE_HEADERS,
  TEAM_TEMPLATE_HEADERS,
  buildWorkbookBuffer,
  parseSheetBuffer,
  validatePlayerRows,
  validateTeamRows,
  normalizePhone,
} = require('../utils/excel');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

// ---------------- PLAYER EXCEL ROUTES ----------------

// GET /api/excel/players/template
router.get(
  '/players/template',
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.query.tournamentId);
    const cats = tournament.basePriceCategories || [];
    const sampleA = cats[0] || { code: 'A', price: 2000 };
    const sampleB = cats[1] || { code: 'B', price: 1000 };

    const sampleRows = [
      {
        Name: 'Rohit Sharma',
        Role: 'Batsman',
        Age: 26,
        Area: 'Shivaji Nagar',
        Phone: '9876543210',
        Category: sampleA.code,
        BasePrice: sampleA.price,
        PhotoURL: '',
      },
      {
        Name: 'Jasprit Patel',
        Role: 'Bowler',
        Age: 24,
        Area: 'Gandhi Road',
        Phone: '9876543211',
        Category: sampleB.code,
        BasePrice: sampleB.price,
        PhotoURL: '',
      },
    ];

    const buffer = buildWorkbookBuffer('PlayersTemplate', sampleRows, PLAYER_TEMPLATE_HEADERS);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="players-template.xlsx"');
    res.send(buffer);
  })
);

// POST /api/excel/players/preview (admin) - parses & validates without inserting
router.post(
  '/players/preview',
  authenticate,
  authorize('admin'),
  excelUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError('Please upload an .xlsx or .csv file', 400);

    const tournament = await getActiveTournament(req.body.tournamentId);
    const rawRows = parseSheetBuffer(req.file.buffer);
    if (!rawRows.length) {
      throw new AppError('The uploaded file contains no data rows', 400);
    }

    const { data: existing, error } = await supabase
      .from('players')
      .select('phone')
      .eq('tournament_id', tournament._id);
    throwIfError(error);

    const existingPhones = new Set((existing || []).map((p) => normalizePhone(p.phone)));

    const result = validatePlayerRows(rawRows, tournament, existingPhones);
    res.json({
      fileName: req.file.originalname,
      ...result,
    });
  })
);

// POST /api/excel/players/import (admin) - bulk inserts validated rows
router.post(
  '/players/import',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.body.tournamentId);
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    const autoApprove = req.body.autoApprove !== false;

    if (!rows.length) {
      throw new AppError('No rows provided to import', 400);
    }

    const { data: existing, error: existErr } = await supabase
      .from('players')
      .select('phone')
      .eq('tournament_id', tournament._id);
    throwIfError(existErr);
    const existingPhones = new Set((existing || []).map((p) => normalizePhone(p.phone)));

    const normalizedInput = rows.map((r) => ({
      Name: r.name ?? r.Name,
      Role: r.role ?? r.Role,
      Age: r.age ?? r.Age,
      Area: r.area ?? r.Area,
      Phone: r.phone ?? r.Phone,
      Category: r.category ?? r.Category,
      BasePrice: r.basePrice ?? r.BasePrice,
      PhotoURL: r.photo ?? r.PhotoURL,
    }));

    const validation = validatePlayerRows(normalizedInput, tournament, existingPhones);
    const toInsert = validation.validRows.map((r) => ({
      tournament_id: tournament._id,
      name: r.name,
      role: r.role,
      age: r.age,
      area: r.area,
      phone: r.phone,
      category: r.category,
      base_price: r.basePrice,
      photo: r.photo || '',
      status: autoApprove ? 'approved' : 'registered',
    }));

    let importedCount = 0;
    if (toInsert.length > 0) {
      const { data: inserted, error: insErr } = await supabase
        .from('players')
        .upsert(toInsert, { onConflict: 'tournament_id,phone', ignoreDuplicates: true })
        .select('id');
      throwIfError(insErr);
      importedCount = (inserted || []).length;
    }

    res.status(201).json({
      imported: importedCount,
      skipped: validation.errorRows.length,
      errorRows: validation.errorRows,
      message: `Imported ${importedCount} player(s), skipped ${validation.errorRows.length}.`,
    });
  })
);

// POST /api/excel/players/errors-export (admin) - returns error rows as downloadable .xlsx
router.post(
  '/players/errors-export',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const errorRows = Array.isArray(req.body.errorRows) ? req.body.errorRows : [];
    const formatted = errorRows.map((r) => ({
      Row: r.rowNumber,
      Name: r.name,
      Role: r.role,
      Age: r.age,
      Area: r.area,
      Phone: r.phone,
      Category: r.category,
      BasePrice: r.basePrice,
      PhotoURL: r.photo,
      Errors: Array.isArray(r.errors) ? r.errors.join('; ') : String(r.errors || ''),
    }));

    const buffer = buildWorkbookBuffer('ErrorRows', formatted);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="player-import-errors.xlsx"');
    res.send(buffer);
  })
);

// ---------------- TEAM EXCEL ROUTES ----------------

// GET /api/excel/teams/template
router.get(
  '/teams/template',
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.query.tournamentId);
    const sampleRows = [
      {
        Name: 'Village Tigers',
        ShortName: 'VTG',
        OwnerName: 'Ramesh Verma',
        OwnerEmail: 'tigers@example.com',
        OwnerPassword: 'password123',
        TotalPurse: tournament.teamPurse,
        Color: '#f59e0b',
        LogoURL: '',
      },
    ];
    const buffer = buildWorkbookBuffer('TeamsTemplate', sampleRows, TEAM_TEMPLATE_HEADERS);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="teams-template.xlsx"');
    res.send(buffer);
  })
);

// POST /api/excel/teams/preview (admin)
router.post(
  '/teams/preview',
  authenticate,
  authorize('admin'),
  excelUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError('Please upload an .xlsx or .csv file', 400);
    const tournament = await getActiveTournament(req.body.tournamentId);
    const rawRows = parseSheetBuffer(req.file.buffer);
    if (!rawRows.length) throw new AppError('No data rows found in file', 400);

    const [teamsRes, usersRes] = await Promise.all([
      supabase.from('teams').select('name').eq('tournament_id', tournament._id),
      supabase.from('users').select('email'),
    ]);
    throwIfError(teamsRes.error);
    throwIfError(usersRes.error);

    const result = validateTeamRows(
      rawRows,
      tournament,
      new Set((teamsRes.data || []).map((t) => t.name.toLowerCase())),
      new Set((usersRes.data || []).map((u) => u.email.toLowerCase()))
    );
    res.json({ fileName: req.file.originalname, ...result });
  })
);

// POST /api/excel/teams/import (admin)
router.post(
  '/teams/import',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.body.tournamentId);
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    if (!rows.length) throw new AppError('No rows provided to import', 400);

    const [teamsRes, usersRes] = await Promise.all([
      supabase.from('teams').select('name').eq('tournament_id', tournament._id),
      supabase.from('users').select('email'),
    ]);
    throwIfError(teamsRes.error);
    throwIfError(usersRes.error);

    const normalized = rows.map((r) => ({
      Name: r.name ?? r.Name,
      ShortName: r.shortName ?? r.ShortName,
      OwnerName: r.ownerName ?? r.OwnerName,
      OwnerEmail: r.ownerEmail ?? r.OwnerEmail,
      OwnerPassword: r.ownerPassword ?? r.OwnerPassword,
      TotalPurse: r.totalPurse ?? r.TotalPurse,
      Color: r.color ?? r.Color,
      LogoURL: r.logo ?? r.LogoURL,
    }));

    const validation = validateTeamRows(
      normalized,
      tournament,
      new Set((teamsRes.data || []).map((t) => t.name.toLowerCase())),
      new Set((usersRes.data || []).map((u) => u.email.toLowerCase()))
    );

    let imported = 0;
    for (const r of validation.validRows) {
      const { data: teamRow, error: teamErr } = await supabase
        .from('teams')
        .insert({
          tournament_id: tournament._id,
          name: r.name,
          short_name: r.shortName,
          owner_name: r.ownerName,
          owner_email: r.ownerEmail,
          total_purse: r.totalPurse,
          remaining_purse: r.totalPurse,
          color: r.color || '#0ea5e9',
          logo: r.logo || '',
          players_bought: 0,
        })
        .select('*')
        .single();
      throwIfError(teamErr);

      const passwordHash = await bcrypt.hash(r.ownerPassword, 10);
      const { data: userRow, error: userErr } = await supabase
        .from('users')
        .insert({
          name: r.ownerName,
          email: r.ownerEmail,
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

      const { error: updErr } = await supabase
        .from('teams')
        .update({ owner_user_id: userRow.id })
        .eq('id', teamRow.id);
      throwIfError(updErr);
      imported += 1;
    }

    res.status(201).json({
      imported,
      skipped: validation.errorRows.length,
      errorRows: validation.errorRows,
      message: `Imported ${imported} team(s), skipped ${validation.errorRows.length}.`,
    });
  })
);

// ---------------- EXPORT ROUTES ----------------

// GET /api/excel/export/players
router.get(
  '/export/players',
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.query.tournamentId);
    const { data, error } = await supabase
      .from('players')
      .select('*, sold_to_team:teams!players_sold_to_team_id_fkey(id, name, short_name)')
      .eq('tournament_id', tournament._id)
      .order('category', { ascending: true })
      .order('name', { ascending: true });
    throwIfError(error);

    const players = (data || []).map(mapPlayer);
    const rows = players.map((p) => ({
      Name: p.name,
      Role: p.role,
      Age: p.age,
      Area: p.area,
      Phone: p.phone,
      Category: p.category,
      BasePrice: p.basePrice,
      Status: p.status,
      SoldPrice: p.soldPrice ?? '',
      Team: p.soldToTeamId ? p.soldToTeamId.name : '',
    }));

    const buffer = buildWorkbookBuffer('Players', rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="players-list.xlsx"');
    res.send(buffer);
  })
);

// GET /api/excel/export/squads
router.get(
  '/export/squads',
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.query.tournamentId);
    const [teamsRes, playersRes] = await Promise.all([
      supabase
        .from('teams')
        .select('*')
        .eq('tournament_id', tournament._id)
        .order('name', { ascending: true }),
      supabase
        .from('players')
        .select('*, sold_to_team:teams!players_sold_to_team_id_fkey(id, name, short_name)')
        .eq('tournament_id', tournament._id)
        .eq('status', 'sold')
        .order('sold_price', { ascending: false }),
    ]);
    throwIfError(teamsRes.error);
    throwIfError(playersRes.error);

    const teams = (teamsRes.data || []).map(mapTeam);
    const soldPlayers = (playersRes.data || []).map(mapPlayer);

    const rows = [];
    for (const team of teams) {
      const squad = soldPlayers.filter((p) => String(p.soldToTeamId?._id) === String(team._id));
      if (!squad.length) {
        rows.push({
          Team: team.name,
          Owner: team.ownerName,
          Player: '(No players yet)',
          Role: '',
          Category: '',
          SoldPrice: '',
          RemainingPurse: team.remainingPurse,
        });
      } else {
        for (const p of squad) {
          rows.push({
            Team: team.name,
            Owner: team.ownerName,
            Player: p.name,
            Role: p.role,
            Category: p.category,
            SoldPrice: p.soldPrice,
            RemainingPurse: team.remainingPurse,
          });
        }
      }
    }

    const buffer = buildWorkbookBuffer('TeamSquads', rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="team-squads.xlsx"');
    res.send(buffer);
  })
);

// GET /api/excel/export/results
router.get(
  '/export/results',
  asyncHandler(async (req, res) => {
    const tournament = await getActiveTournament(req.query.tournamentId);
    const { data, error } = await supabase
      .from('players')
      .select('*, sold_to_team:teams!players_sold_to_team_id_fkey(id, name, short_name)')
      .eq('tournament_id', tournament._id)
      .in('status', ['sold', 'unsold'])
      .order('status', { ascending: true })
      .order('sold_price', { ascending: false });
    throwIfError(error);

    const players = (data || []).map(mapPlayer);
    const rows = players.map((p) => ({
      Player: p.name,
      Role: p.role,
      Category: p.category,
      Area: p.area,
      BasePrice: p.basePrice,
      Status: p.status.toUpperCase(),
      SoldPrice: p.soldPrice ?? '',
      Team: p.soldToTeamId ? p.soldToTeamId.name : '',
      SoldAt: p.soldAt ? new Date(p.soldAt).toLocaleString() : '',
    }));

    const buffer = buildWorkbookBuffer('AuctionResults', rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="auction-results.xlsx"');
    res.send(buffer);
  })
);

module.exports = router;
