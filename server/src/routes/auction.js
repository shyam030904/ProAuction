const express = require('express');
const { z } = require('zod');
const { authenticate, authorize } = require('../middleware/auth');
const { asyncHandler, AppError } = require('../utils/errors');
const { getActiveTournament } = require('../utils/tournament');
const auctionManager = require('../sockets/AuctionManager');

const router = express.Router();

async function resolveTournamentId(rawId) {
  if (rawId) return rawId;
  const active = await getActiveTournament(null);
  return active._id;
}

// GET /api/auction/state (public - used on initial load & reconnect)
router.get(
  '/state',
  asyncHandler(async (req, res) => {
    const tournamentId = await resolveTournamentId(req.query.tournamentId);
    const snapshot = await auctionManager.getSession(tournamentId).getSnapshot();
    res.json(snapshot);
  })
);

// POST /api/auction/start (admin)
router.post(
  '/start',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournamentId = await resolveTournamentId(req.body.tournamentId);
    const snapshot = await auctionManager.getSession(tournamentId).startAuction({
      orderMode: req.body.orderMode || 'category',
      skipSlideshow: Boolean(req.body.skipSlideshow),
    });
    res.json(snapshot);
  })
);

// POST /api/auction/pick (admin)
router.post(
  '/pick',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        tournamentId: z.string().optional(),
        playerId: z.string().optional().nullable(),
      })
      .parse(req.body || {});
    const tournamentId = await resolveTournamentId(body.tournamentId);
    const snapshot = await auctionManager
      .getSession(tournamentId)
      .nextPlayer(body.playerId || null);
    res.json(snapshot);
  })
);

// POST /api/auction/bid (owner or admin)
router.post(
  '/bid',
  authenticate,
  authorize('owner', 'admin'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        tournamentId: z.string().optional(),
        teamId: z.string().optional(),
        bidId: z.string().optional(),
      })
      .parse(req.body || {});

    const effectiveTeamId = req.user.role === 'owner' ? req.user.teamId : body.teamId;
    if (!effectiveTeamId) {
      throw new AppError('Team ID is required to place a bid', 400);
    }

    const tournamentId = await resolveTournamentId(body.tournamentId);
    const snapshot = await auctionManager.getSession(tournamentId).placeBid({
      teamId: effectiveTeamId,
      userId: req.user.isCaptainLink ? null : req.user._id,
      clientBidId: body.bidId || null,
    });
    res.json(snapshot);
  })
);

// POST /api/auction/undo (admin)
router.post(
  '/undo',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournamentId = await resolveTournamentId(req.body.tournamentId);
    const snapshot = await auctionManager.getSession(tournamentId).undoLastBid();
    res.json(snapshot);
  })
);

// POST /api/auction/sold (admin)
router.post(
  '/sold',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournamentId = await resolveTournamentId(req.body.tournamentId);
    const snapshot = await auctionManager.getSession(tournamentId).markSold();
    res.json(snapshot);
  })
);

// POST /api/auction/unsold (admin)
router.post(
  '/unsold',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournamentId = await resolveTournamentId(req.body.tournamentId);
    const snapshot = await auctionManager.getSession(tournamentId).markUnsold();
    res.json(snapshot);
  })
);

// POST /api/auction/pause (admin)
router.post(
  '/pause',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournamentId = await resolveTournamentId(req.body.tournamentId);
    const snapshot = await auctionManager.getSession(tournamentId).pauseAuction();
    res.json(snapshot);
  })
);

// POST /api/auction/resume (admin)
router.post(
  '/resume',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournamentId = await resolveTournamentId(req.body.tournamentId);
    const snapshot = await auctionManager.getSession(tournamentId).resumeAuction();
    res.json(snapshot);
  })
);

// GET /api/auction/audit-log (admin/organizer)
router.get(
  '/audit-log',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournamentId = await resolveTournamentId(req.query.tournamentId);
    const logs = await auctionManager.getSession(tournamentId).getAuditLog(50);
    res.json({ logs });
  })
);

// POST /api/auction/reauction-unsold (admin)
router.post(
  '/reauction-unsold',
  authenticate,
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const tournamentId = await resolveTournamentId(req.body.tournamentId);
    const result = await auctionManager.getSession(tournamentId).reAuctionUnsold();
    res.json({
      ...result.snapshot,
      movedCount: result.movedCount,
      message: `${result.movedCount} unsold player(s) moved back to the approved queue.`,
    });
  })
);

module.exports = router;
