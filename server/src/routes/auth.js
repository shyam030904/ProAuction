const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { supabase, mapUser, mapTeam, throwIfError } = require('../config/supabase');
const { authenticate, signToken } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

const loginSchema = z.object({
  email: z.string().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

const registerAdminSchema = z.object({
  name: z.string().min(2, 'Name is required'),
  email: z.string().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const googleAuthSchema = z.object({
  accessToken: z.string().min(1, 'Access token is required'),
});

// POST /api/auth/login
router.post(
  '/login',
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const email = req.body.email.toLowerCase().trim();
    const { data: userRow, error } = await supabase
      .from('users')
      .select('*')
      .eq('email', email)
      .maybeSingle();
    throwIfError(error);

    if (!userRow) {
      throw new AppError('Invalid email or password', 401);
    }

    const ok = await bcrypt.compare(req.body.password, userRow.password_hash);
    if (!ok) {
      throw new AppError('Invalid email or password', 401);
    }

    let team = null;
    if (userRow.team_id) {
      const { data: teamRow, error: teamErr } = await supabase
        .from('teams')
        .select('*')
        .eq('id', userRow.team_id)
        .maybeSingle();
      throwIfError(teamErr);
      team = mapTeam(teamRow);
    }

    const user = mapUser(userRow);
    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        teamId: user.teamId,
        team,
      },
    });
  })
);

// POST /api/auth/register - creates a new user account
router.post(
  '/register',
  validateBody(registerAdminSchema),
  asyncHandler(async (req, res) => {
    const email = req.body.email.toLowerCase().trim();
    const { data: existing, error: findErr } = await supabase
      .from('users')
      .select('id')
      .eq('email', email)
      .maybeSingle();
    throwIfError(findErr);

    if (existing) {
      throw new AppError('An account with this email already exists', 409);
    }

    const passwordHash = await bcrypt.hash(req.body.password, 10);
    const { data: userRow, error } = await supabase
      .from('users')
      .insert({
        name: req.body.name.trim(),
        email,
        password_hash: passwordHash,
        role: 'admin',
        team_id: null,
      })
      .select('*')
      .single();
    throwIfError(error);

    const user = mapUser(userRow);
    const token = signToken(user);
    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        teamId: null,
      },
    });
  })
);

// POST /api/auth/setup-admin (only works when no admin exists yet)
router.post(
  '/setup-admin',
  validateBody(registerAdminSchema),
  asyncHandler(async (req, res) => {
    const { count, error: countErr } = await supabase
      .from('users')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'admin');
    throwIfError(countErr);

    if ((count || 0) > 0) {
      throw new AppError('Admin account already exists. Please log in.', 403);
    }

    const passwordHash = await bcrypt.hash(req.body.password, 10);
    const { data: userRow, error } = await supabase
      .from('users')
      .insert({
        name: req.body.name.trim(),
        email: req.body.email.toLowerCase().trim(),
        password_hash: passwordHash,
        role: 'admin',
        team_id: null,
      })
      .select('*')
      .single();
    throwIfError(error);

    const user = mapUser(userRow);
    const token = signToken(user);
    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        teamId: null,
      },
    });
  })
);

// POST /api/auth/google - exchanges a Supabase Google OAuth access_token for an app JWT
router.post(
  '/google',
  validateBody(googleAuthSchema),
  asyncHandler(async (req, res) => {
    const { data: authData, error: authErr } = await supabase.auth.getUser(req.body.accessToken);
    if (authErr || !authData?.user?.email) {
      throw new AppError('Invalid or expired Google session', 401);
    }

    const email = authData.user.email.toLowerCase().trim();
    const displayName =
      authData.user.user_metadata?.full_name ||
      authData.user.user_metadata?.name ||
      email.split('@')[0];

    let { data: userRow, error: findErr } = await supabase
      .from('users')
      .select('*')
      .eq('email', email)
      .maybeSingle();
    throwIfError(findErr);

    if (!userRow) {
      const randomHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
      const { data: created, error: createErr } = await supabase
        .from('users')
        .insert({
          name: displayName,
          email,
          password_hash: randomHash,
          role: 'admin',
          team_id: null,
        })
        .select('*')
        .single();
      throwIfError(createErr);
      userRow = created;
    }

    let team = null;
    if (userRow.team_id) {
      const { data: teamRow, error: teamErr } = await supabase
        .from('teams')
        .select('*')
        .eq('id', userRow.team_id)
        .maybeSingle();
      throwIfError(teamErr);
      team = mapTeam(teamRow);
    }

    const user = mapUser(userRow);
    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        teamId: user.teamId,
        team,
      },
    });
  })
);

// GET /api/auth/me
router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    let team = null;
    if (req.user.teamId) {
      const { data: teamRow, error } = await supabase
        .from('teams')
        .select('*')
        .eq('id', req.user.teamId)
        .maybeSingle();
      throwIfError(error);
      team = mapTeam(teamRow);
    }
    res.json({
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
        teamId: req.user.teamId,
        isCaptainLink: Boolean(req.user.isCaptainLink),
        team,
      },
    });
  })
);

module.exports = router;
