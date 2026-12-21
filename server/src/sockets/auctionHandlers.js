const jwt = require('jsonwebtoken');
const { z } = require('zod');
const env = require('../config/env');
const auctionConfig = require('../config/auctionConfig');
const { supabase, mapUser, throwIfError } = require('../config/supabase');
const auctionManager = require('./AuctionManager');

const joinSchema = z.object({
  tournamentId: z.string().uuid('Valid tournamentId is required'),
  mode: z.enum(['auction', 'watch']).optional(),
});

const tournamentOnlySchema = z.object({
  tournamentId: z.string().uuid('Valid tournamentId is required'),
});

const placeBidSchema = z.object({
  tournamentId: z.string().uuid('Valid tournamentId is required'),
  bidId: z.string().min(1).max(120).optional(),
  expectedSequence: z.number().int().nonnegative().optional(),
});

const startSchema = z.object({
  tournamentId: z.string().uuid('Valid tournamentId is required'),
  orderMode: z.enum(['category', 'random']).default('category'),
  skipSlideshow: z.boolean().optional().default(false),
});

const nextPlayerSchema = z.object({
  tournamentId: z.string().uuid('Valid tournamentId is required'),
  playerId: z.string().uuid().optional().nullable(),
});

const revertSoldSchema = z.object({
  tournamentId: z.string().uuid('Valid tournamentId is required'),
  playerId: z.string().uuid('Valid playerId is required'),
});

const autoBidSchema = z.object({
  tournamentId: z.string().uuid('Valid tournamentId is required'),
  maxAmount: z.coerce.number().positive('Valid maxAmount is required'),
});

async function resolveUserFromToken(token) {
  // 1. Try app JWT (users or single-use captain invite link)
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (payload.isCaptainLink) {
      const { data: invite, error } = await supabase
        .from('invite_links')
        .select('id, tournament_id, team_id')
        .eq('id', payload.inviteId)
        .eq('team_id', payload.teamId)
        .eq('claimed_session_id', payload.captainSessionId)
        .eq('status', 'claimed')
        .maybeSingle();

      if (error || !invite) {
        throw new Error('Captain invite session revoked or expired');
      }

      return {
        _id: payload.sub,
        id: payload.sub,
        name: payload.captainName || 'Team Captain',
        role: 'owner',
        teamId: payload.teamId,
        tournamentId: invite.tournament_id,
        isCaptainLink: true,
        inviteId: payload.inviteId,
      };
    }

    const { data: userRow, error } = await supabase
      .from('users')
      .select('id, name, email, role, team_id, created_at, updated_at')
      .eq('id', payload.sub)
      .maybeSingle();

    if (error || !userRow) {
      throw new Error('User session not found');
    }
    return mapUser(userRow);
  } catch (jwtErr) {
    // 2. Fallback: verify as Supabase Auth JWT
    const { data: supaData, error: supaErr } = await supabase.auth.getUser(token);
    if (supaErr || !supaData?.user?.email) {
      throw new Error(jwtErr.message || 'Invalid or expired authentication token');
    }

    const { data: userRow, error: dbErr } = await supabase
      .from('users')
      .select('id, name, email, role, team_id, created_at, updated_at')
      .eq('email', supaData.user.email.toLowerCase().trim())
      .maybeSingle();

    if (dbErr || !userRow) {
      throw new Error('Authenticated user is not registered in this app');
    }
    return mapUser(userRow);
  }
}

async function resolveTournamentRole(user, tournamentId, requestedMode) {
  if (!user || requestedMode === 'watch') {
    return { role: 'viewer', teamId: null };
  }

  if (user.role === 'admin') {
    return { role: 'organizer', teamId: null };
  }

  if (user.role === 'owner' && user.teamId) {
    // Verify captain's team belongs to THIS exact tournament
    const { data: teamRow, error: teamErr } = await supabase
      .from('teams')
      .select('id, tournament_id')
      .eq('id', user.teamId)
      .maybeSingle();
    throwIfError(teamErr);

    if (!teamRow || String(teamRow.tournament_id) !== String(tournamentId)) {
      throw new Error('Aap kisi aur tournament ka auction room join nahi kar sakte');
    }

    if (user.isCaptainLink) {
      const { data: invite, error: invErr } = await supabase
        .from('invite_links')
        .select('id')
        .eq('id', user.inviteId)
        .eq('tournament_id', tournamentId)
        .eq('team_id', teamRow.id)
        .eq('status', 'claimed')
        .maybeSingle();
      throwIfError(invErr);
      if (!invite) {
        throw new Error('Captain invite link is tournament ke liye valid nahi hai');
      }
    }

    return { role: 'captain', teamId: teamRow.id };
  }

  return { role: 'viewer', teamId: null };
}

function sendSocketError(socket, ack, err) {
  const payload = {
    code: err.code || 'AUCTION_ERROR',
    message: err.message || 'Something went wrong',
  };
  socket.emit('auction:error', payload);
  if (typeof ack === 'function') {
    ack({ ok: false, error: payload.message, code: payload.code });
  }
}

function assertJoinedTournament(socket, tournamentId) {
  if (!socket.data.tournamentId || String(socket.data.tournamentId) !== String(tournamentId)) {
    const err = new Error('Aap is tournament room mein joined nahi hain');
    err.code = 'ROOM_MISMATCH';
    throw err;
  }
}

function assertOrganizer(socket) {
  if (socket.data.role !== 'organizer') {
    const err = new Error('Sirf organizer yeh action kar sakta hai');
    err.code = 'FORBIDDEN';
    throw err;
  }
}

function attachSocketHandlers(io) {
  auctionManager.setIO(io);

  // Handshake JWT authentication
  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
      const token = socket.handshake.auth?.token || bearer || null;

      if (!token) {
        // Anonymous connection allowed ONLY for public /watch/:tournamentId viewer mode
        socket.data.user = null;
        socket.data.isAnonymous = true;
        socket.data.role = 'viewer';
        socket.data.teamId = null;
        return next();
      }

      const user = await resolveUserFromToken(token);
      socket.data.user = user;
      socket.data.isAnonymous = false;
      return next();
    } catch (err) {
      return next(new Error(err.message || 'Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    // 1. Join isolated tournament room: auction:<tournamentId>
    socket.on('join_auction', async (rawPayload, ack) => {
      try {
        const { tournamentId, mode } = joinSchema.parse(rawPayload || {});

        // Leave any previous auction room on this socket
        for (const room of socket.rooms) {
          if (room.startsWith('auction:') && room !== `auction:${tournamentId}`) {
            socket.leave(room);
          }
        }

        // Verify tournament exists
        const { data: tournamentRow, error: tErr } = await supabase
          .from('tournaments')
          .select('id')
          .eq('id', tournamentId)
          .maybeSingle();
        throwIfError(tErr);
        if (!tournamentRow) {
          throw new Error('Tournament not found');
        }

        const { role, teamId } = await resolveTournamentRole(socket.data.user, tournamentId, mode);

        const room = `auction:${tournamentId}`;
        socket.join(room);
        socket.data.tournamentId = tournamentId;
        socket.data.role = role;
        socket.data.teamId = teamId;

        const session = auctionManager.getSession(tournamentId);
        const snapshot = await session.getSnapshot();

        socket.emit('auction:state', {
          ...snapshot,
          viewerContext: { role, myTeamId: teamId },
        });
        if (typeof ack === 'function') {
          ack({ ok: true, role, myTeamId: teamId, snapshot });
        }
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    // 2. Captain: Place bid (server-authoritative amount & teamId)
    socket.on('place_bid', async (rawPayload, ack) => {
      try {
        const { tournamentId, bidId, expectedSequence } = placeBidSchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);

        if (socket.data.role !== 'captain' || !socket.data.teamId) {
          const err = new Error('Sirf verified team captain bid laga sakta hai');
          err.code = 'FORBIDDEN';
          throw err;
        }

        // Per-socket bid rate limit (1 bid per 500ms)
        const now = Date.now();
        if (
          socket.data.lastBidAt &&
          now - socket.data.lastBidAt < auctionConfig.BID_RATE_LIMIT_MS
        ) {
          const err = new Error('Bahut tez bid! Thoda ruk kar try karein');
          err.code = 'RATE_LIMITED';
          throw err;
        }
        socket.data.lastBidAt = now;

        const session = auctionManager.getSession(tournamentId);
        const snapshot = await session.placeBid({
          teamId: socket.data.teamId,
          userId: socket.data.user?.isCaptainLink ? null : socket.data.user?.id || null,
          clientBidId: bidId || null,
          expectedSequence: expectedSequence ?? null,
        });

        if (typeof ack === 'function') {
          ack({ ok: true, snapshot });
        }
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    // 3. Captain auto-bid controls
    socket.on('auction:set_auto_bid', async (rawPayload, ack) => {
      try {
        const { tournamentId, maxAmount } = autoBidSchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        if (socket.data.role !== 'captain' || !socket.data.teamId) {
          const err = new Error('Sirf verified team captain auto-bid set kar sakta hai');
          err.code = 'FORBIDDEN';
          throw err;
        }
        const snapshot = await auctionManager.getSession(tournamentId).setAutoBid({
          teamId: socket.data.teamId,
          userId: socket.data.user?.isCaptainLink ? null : socket.data.user?.id || null,
          maxAmount,
        });
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:cancel_auto_bid', async (rawPayload, ack) => {
      try {
        const { tournamentId } = tournamentOnlySchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        if (socket.data.role !== 'captain' || !socket.data.teamId) {
          const err = new Error('Sirf verified team captain auto-bid cancel kar sakta hai');
          err.code = 'FORBIDDEN';
          throw err;
        }
        const snapshot = await auctionManager
          .getSession(tournamentId)
          .cancelAutoBid({ teamId: socket.data.teamId });
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    // 4. Organizer controls (strictly role-checked)
    socket.on('auction:start', async (rawPayload, ack) => {
      try {
        const { tournamentId, orderMode, skipSlideshow } = startSchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const snapshot = await auctionManager
          .getSession(tournamentId)
          .startAuction({ orderMode, skipSlideshow });
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:pause', async (rawPayload, ack) => {
      try {
        const { tournamentId } = tournamentOnlySchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const snapshot = await auctionManager.getSession(tournamentId).pauseAuction();
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:resume', async (rawPayload, ack) => {
      try {
        const { tournamentId } = tournamentOnlySchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const snapshot = await auctionManager.getSession(tournamentId).resumeAuction();
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:next_player', async (rawPayload, ack) => {
      try {
        const { tournamentId, playerId } = nextPlayerSchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const snapshot = await auctionManager
          .getSession(tournamentId)
          .nextPlayer(playerId || null);
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:skip_player', async (rawPayload, ack) => {
      try {
        const { tournamentId } = tournamentOnlySchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const actor = {
          id: socket.data.user?.isCaptainLink ? null : socket.data.user?.id || null,
          name: socket.data.user?.name || 'Organizer',
        };
        const snapshot = await auctionManager.getSession(tournamentId).skipPlayer(actor);
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:undo_bid', async (rawPayload, ack) => {
      try {
        const { tournamentId } = tournamentOnlySchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const actor = {
          id: socket.data.user?.isCaptainLink ? null : socket.data.user?.id || null,
          name: socket.data.user?.name || 'Organizer',
        };
        const snapshot = await auctionManager.getSession(tournamentId).undoLastBid(actor);
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:mark_sold', async (rawPayload, ack) => {
      try {
        const { tournamentId } = tournamentOnlySchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const actor = {
          id: socket.data.user?.isCaptainLink ? null : socket.data.user?.id || null,
          name: socket.data.user?.name || 'Organizer',
        };
        const snapshot = await auctionManager.getSession(tournamentId).markSold(actor);
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:mark_unsold', async (rawPayload, ack) => {
      try {
        const { tournamentId } = tournamentOnlySchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const actor = {
          id: socket.data.user?.isCaptainLink ? null : socket.data.user?.id || null,
          name: socket.data.user?.name || 'Organizer',
        };
        const snapshot = await auctionManager.getSession(tournamentId).markUnsold(actor);
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:revert_sold', async (rawPayload, ack) => {
      try {
        const { tournamentId, playerId } = revertSoldSchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const actor = {
          id: socket.data.user?.isCaptainLink ? null : socket.data.user?.id || null,
          name: socket.data.user?.name || 'Organizer',
        };
        const snapshot = await auctionManager
          .getSession(tournamentId)
          .revertSoldPlayer(playerId, actor);
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:reauction_unsold', async (rawPayload, ack) => {
      try {
        const { tournamentId } = tournamentOnlySchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const actor = {
          id: socket.data.user?.isCaptainLink ? null : socket.data.user?.id || null,
          name: socket.data.user?.name || 'Organizer',
        };
        const result = await auctionManager.getSession(tournamentId).reAuctionUnsold(actor);
        if (typeof ack === 'function') ack({ ok: true, ...result });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });

    socket.on('auction:end', async (rawPayload, ack) => {
      try {
        const { tournamentId } = tournamentOnlySchema.parse(rawPayload || {});
        assertJoinedTournament(socket, tournamentId);
        assertOrganizer(socket);
        const actor = {
          id: socket.data.user?.isCaptainLink ? null : socket.data.user?.id || null,
          name: socket.data.user?.name || 'Organizer',
        };
        const snapshot = await auctionManager.getSession(tournamentId).endAuction(actor);
        if (typeof ack === 'function') ack({ ok: true, snapshot });
      } catch (err) {
        sendSocketError(socket, ack, err);
      }
    });
  });
}

module.exports = { attachSocketHandlers };
