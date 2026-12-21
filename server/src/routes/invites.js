const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const {
  supabase,
  mapInviteLink,
  mapTeam,
  mapUser,
  throwIfError,
} = require('../config/supabase');
const { authenticate, authorize, signToken } = require('../middleware/auth');
const env = require('../config/env');
const { getActiveTournament } = require('../utils/tournament');
const { asyncHandler, AppError } = require('../utils/errors');

const router = express.Router();

const generateSchema = z.object({
  teamId: z.string().min(1, 'teamId is required'),
  invitedEmail: z.string().trim().email('Valid captain email is required'),
  expiresInHours: z.coerce.number().min(1).max(720).optional().default(168),
});

const claimGoogleSchema = z.object({
  accessToken: z.string().min(1, 'Google access token is required'),
});

// GET /api/invites (admin or owner) - returns latest invite link(s)
router.get(
  '/',
  authenticate,
  authorize('admin', 'owner'),
  asyncHandler(async (req, res) => {
    if (req.user.isCaptainLink) {
      throw new AppError('Only team owners or admins can manage invite links', 403);
    }

    const tournament = await getActiveTournament(req.query.tournamentId);
    let query = supabase
      .from('invite_links')
      .select('*, team:teams(id, name, short_name, logo, color)')
      .eq('tournament_id', tournament._id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (req.user.role === 'owner') {
      query = query.eq('team_id', req.user.teamId);
    } else if (req.query.teamId) {
      query = query.eq('team_id', req.query.teamId);
    }

    const { data, error } = await query;
    throwIfError(error);

    res.json({ invites: (data || []).map(mapInviteLink) });
  })
);

// POST /api/invites/generate (admin or owner) - creates fresh invite link for invited_email, revoking old ones
router.post(
  '/generate',
  authenticate,
  authorize('admin', 'owner'),
  asyncHandler(async (req, res) => {
    if (req.user.isCaptainLink) {
      throw new AppError('Only team owners or admins can generate invite links', 403);
    }

    const { teamId, invitedEmail, expiresInHours } = generateSchema.parse(req.body || {});
    if (req.user.role === 'owner' && String(req.user.teamId) !== String(teamId)) {
      throw new AppError('You can only create an invite link for your own team', 403);
    }

    const { data: teamRow, error: teamErr } = await supabase
      .from('teams')
      .select('*')
      .eq('id', teamId)
      .maybeSingle();
    throwIfError(teamErr);
    if (!teamRow) throw new AppError('Team not found', 404);

    // Revoke any previous active or claimed links for this team
    const { error: revErr } = await supabase
      .from('invite_links')
      .update({ status: 'revoked' })
      .eq('team_id', teamRow.id)
      .in('status', ['active', 'claimed']);
    throwIfError(revErr);

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString();

    const { data: created, error: createErr } = await supabase
      .from('invite_links')
      .insert({
        tournament_id: teamRow.tournament_id,
        team_id: teamRow.id,
        token,
        invited_email: invitedEmail.toLowerCase().trim(),
        created_by: req.user._id,
        status: 'active',
        expires_at: expiresAt,
      })
      .select('*, team:teams(id, name, short_name, logo, color)')
      .single();
    throwIfError(createErr);

    const baseClientUrl = env.clientUrl.split(',')[0].trim().replace(/\/+$/, '');
    res.status(201).json({
      invite: mapInviteLink(created),
      inviteUrl: `${baseClientUrl}/join/${created.token}`,
    });
  })
);

// POST /api/invites/:id/revoke (admin or owner)
router.post(
  '/:id/revoke',
  authenticate,
  authorize('admin', 'owner'),
  asyncHandler(async (req, res) => {
    if (req.user.isCaptainLink) {
      throw new AppError('Only team owners or admins can revoke invite links', 403);
    }

    const { data: inviteRow, error: findErr } = await supabase
      .from('invite_links')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    throwIfError(findErr);
    if (!inviteRow) throw new AppError('Invite link not found', 404);

    if (req.user.role === 'owner' && String(req.user.teamId) !== String(inviteRow.team_id)) {
      throw new AppError('You can only revoke invite links for your own team', 403);
    }

    const { data: updated, error: updErr } = await supabase
      .from('invite_links')
      .update({ status: 'revoked' })
      .eq('id', inviteRow.id)
      .select('*')
      .single();
    throwIfError(updErr);

    res.json({
      invite: mapInviteLink(updated),
      message: 'Invite link revoked.',
    });
  })
);

// GET /api/invites/info/:token (public) - checks link validity before claiming
router.get(
  '/info/:token',
  asyncHandler(async (req, res) => {
    const { data: inviteRow, error } = await supabase
      .from('invite_links')
      .select(
        '*, team:teams(id, name, short_name, logo, color), tournament:tournaments(id, name, sport)'
      )
      .eq('token', req.params.token)
      .maybeSingle();
    throwIfError(error);

    if (!inviteRow) {
      throw new AppError('Invite link is invalid or unavailable', 404);
    }

    const mapped = mapInviteLink(inviteRow);
    const isExpired = mapped.expiresAt && new Date(mapped.expiresAt).getTime() < Date.now();
    res.json({
      invite: {
        status: isExpired && mapped.status === 'active' ? 'expired' : mapped.status,
        expiresAt: mapped.expiresAt,
        team: mapped.teamId,
        tournament: mapped.tournamentId,
      },
    });
  })
);

// POST /api/invites/claim/:token (public) - Google OAuth email-verified captain claim
router.post(
  '/claim/:token',
  asyncHandler(async (req, res) => {
    const { accessToken } = claimGoogleSchema.parse(req.body || {});

    const { data: authData, error: authErr } = await supabase.auth.getUser(accessToken);
    if (authErr || !authData?.user?.email) {
      throw new AppError('Invalid or expired Google session', 401);
    }

    const googleEmail = authData.user.email.toLowerCase().trim();
    const displayName =
      authData.user.user_metadata?.full_name ||
      authData.user.user_metadata?.name ||
      googleEmail.split('@')[0];

    const { data: inviteRow, error: findErr } = await supabase
      .from('invite_links')
      .select('*')
      .eq('token', req.params.token)
      .maybeSingle();
    throwIfError(findErr);

    if (!inviteRow) {
      throw new AppError('Invite link is invalid or unavailable', 404);
    }
    if (inviteRow.status === 'revoked') {
      throw new AppError('This invite link has been revoked by the organizer.', 410);
    }
    if (inviteRow.expires_at && new Date(inviteRow.expires_at).getTime() < Date.now()) {
      throw new AppError('This invite link has expired. Ask the organizer for a new link.', 410);
    }

    const invitedEmail = String(inviteRow.invited_email || '').toLowerCase().trim();
    if (!invitedEmail || googleEmail !== invitedEmail) {
      throw new AppError(
        'This invite is for a different email. Please sign in with the invited email.',
        403
      );
    }

    const nowIso = new Date().toISOString();
    if (inviteRow.status === 'active') {
      const { error: claimErr } = await supabase
        .from('invite_links')
        .update({
          status: 'claimed',
          claimed_by_name: displayName,
          claimed_at: nowIso,
        })
        .eq('id', inviteRow.id)
        .eq('status', 'active');
      throwIfError(claimErr);
    } else if (inviteRow.status !== 'claimed') {
      throw new AppError('Invite link is invalid or unavailable', 400);
    }

    const { data: teamRow, error: teamErr } = await supabase
      .from('teams')
      .select('*')
      .eq('id', inviteRow.team_id)
      .maybeSingle();
    throwIfError(teamErr);
    if (!teamRow) throw new AppError('Team not found', 404);

    // Link user to this team as captain/owner
    let { data: userRow, error: userFindErr } = await supabase
      .from('users')
      .select('*')
      .eq('email', googleEmail)
      .maybeSingle();
    throwIfError(userFindErr);

    if (!userRow) {
      const randomHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
      const { data: createdUser, error: createUserErr } = await supabase
        .from('users')
        .insert({
          name: displayName,
          email: googleEmail,
          password_hash: randomHash,
          role: 'owner',
          team_id: teamRow.id,
        })
        .select('*')
        .single();
      throwIfError(createUserErr);
      userRow = createdUser;
    } else {
      const { data: updatedUser, error: updUserErr } = await supabase
        .from('users')
        .update({
          role: 'owner',
          team_id: teamRow.id,
        })
        .eq('id', userRow.id)
        .select('*')
        .single();
      throwIfError(updUserErr);
      userRow = updatedUser;
    }

    const teamUpdates = {
      owner_user_id: userRow.id,
      owner_email: googleEmail,
    };
    if (!teamRow.owner_name) {
      teamUpdates.owner_name = displayName;
    }
    const { data: updatedTeam, error: updTeamErr } = await supabase
      .from('teams')
      .update(teamUpdates)
      .eq('id', teamRow.id)
      .select('*')
      .single();
    throwIfError(updTeamErr);

    const user = mapUser(userRow);
    const team = mapTeam(updatedTeam);
    const jwtToken = signToken(user);

    res.json({
      token: jwtToken,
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

module.exports = router;
