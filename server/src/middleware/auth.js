const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { supabase, mapUser } = require('../config/supabase');
const { AppError } = require('../utils/errors');

/**
 * Verifies JWT from Authorization header ("Bearer <token>")
 * and attaches `req.user` (without passwordHash).
 * Also validates single-use Captain Invite sessions so revoking or
 * regenerating a link immediately invalidates the old device.
 */
async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      return next(new AppError('Authentication required', 401));
    }

    const payload = jwt.verify(token, env.jwtSecret);

    // Single-use Captain Invite session
    if (payload.isCaptainLink) {
      const { data: invite, error } = await supabase
        .from('invite_links')
        .select('id')
        .eq('id', payload.inviteId)
        .eq('team_id', payload.teamId)
        .eq('claimed_session_id', payload.captainSessionId)
        .eq('status', 'claimed')
        .maybeSingle();

      if (error || !invite) {
        return next(
          new AppError('This captain link session has been revoked or replaced.', 401)
        );
      }

      req.user = {
        _id: payload.sub,
        name: payload.captainName || 'Team Captain',
        email: null,
        role: 'owner',
        teamId: payload.teamId,
        isCaptainLink: true,
        inviteId: payload.inviteId,
      };
      return next();
    }

    const { data: userRow, error } = await supabase
      .from('users')
      .select('id, name, email, role, team_id, created_at, updated_at')
      .eq('id', payload.sub)
      .maybeSingle();

    if (error || !userRow) {
      return next(new AppError('Invalid or expired session', 401));
    }

    req.user = mapUser(userRow);
    next();
  } catch (err) {
    next(new AppError('Invalid or expired token', 401));
  }
}

/**
 * Role guard factory: authorize('admin') or authorize('admin', 'owner').
 */
function authorize(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action', 403));
    }
    next();
  };
}

function signToken(user) {
  const userId = (user._id || user.id).toString();
  return jwt.sign(
    {
      sub: userId,
      role: user.role,
      teamId: user.teamId ? user.teamId.toString() : null,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

function signCaptainToken({ invite, team, captainName, sessionId }) {
  const inviteId = (invite._id || invite.id).toString();
  const teamId = (team._id || team.id).toString();
  return jwt.sign(
    {
      sub: `captain:${inviteId}`,
      role: 'owner',
      teamId,
      isCaptainLink: true,
      inviteId,
      captainSessionId: sessionId,
      captainName,
    },
    env.jwtSecret,
    { expiresIn: '24h' }
  );
}

module.exports = { authenticate, authorize, signToken, signCaptainToken };
