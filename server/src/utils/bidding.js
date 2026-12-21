const auctionConfig = require('../config/auctionConfig');

const DEFAULT_BASE_PRICE = auctionConfig.BASE_PRICE;
const DEFAULT_INCREMENT_SLABS = auctionConfig.INCREMENT_SLABS;

function getIncrementForBid(currentAmount, slabs = []) {
  const effectiveSlabs =
    Array.isArray(slabs) && slabs.length > 0 ? slabs : DEFAULT_INCREMENT_SLABS;

  // Sort finite thresholds ascending, keeping open-ended (upTo: null) slab last
  const sorted = [...effectiveSlabs].sort((a, b) => {
    const aMax = a.upTo == null ? Infinity : Number(a.upTo);
    const bMax = b.upTo == null ? Infinity : Number(b.upTo);
    return aMax - bMax;
  });

  for (const slab of sorted) {
    if (slab.upTo == null || currentAmount < Number(slab.upTo)) {
      return Number(slab.increment);
    }
  }

  const fallbackLast = sorted[sorted.length - 1];
  return fallbackLast ? Number(fallbackLast.increment) : 5000;
}

/**
 * Returns the exact next valid bid amount.
 * - If no team has bid yet (hasBids === false), opening bid is basePrice (default 2000).
 * - Otherwise, currentBid + slab increment.
 */
function getNextValidBid(currentBid, basePrice, hasBids, slabs = []) {
  if (!hasBids) {
    const opening = Number(basePrice);
    return Number.isFinite(opening) && opening > 0 ? opening : DEFAULT_BASE_PRICE;
  }
  const inc = getIncrementForBid(Number(currentBid), slabs);
  return Number(currentBid) + inc;
}

function getMinBasePrice(tournament) {
  const cats = tournament?.basePriceCategories || [];
  if (!cats.length) return DEFAULT_BASE_PRICE;
  const prices = cats.map((c) => Number(c.price)).filter((p) => Number.isFinite(p) && p > 0);
  return prices.length ? Math.min(...prices) : DEFAULT_BASE_PRICE;
}

/**
 * Computes the maximum amount a team is legally allowed to bid right now
 * while still keeping enough purse to fill remaining minimum squad slots:
 *   purse_left_after_bid >= (players_per_team - players_bought - 1) * BASE_PRICE
 */
function getMaxAllowedBid(team, tournament) {
  const remainingPurse = Number(team.remainingPurse) || 0;
  const playersBought = Number(team.playersBought) || 0;
  const maxSquadSize = Number(tournament.maxSquadSize);
  const minSquadSize = Number(tournament.minSquadSize || maxSquadSize || 1);

  if (Number.isFinite(maxSquadSize) && maxSquadSize > 0 && playersBought >= maxSquadSize) {
    return 0;
  }

  const playersStillNeeded = Math.max(1, minSquadSize - playersBought);
  const reservedPurse = (playersStillNeeded - 1) * DEFAULT_BASE_PRICE;
  return Math.max(0, remainingPurse - reservedPurse);
}

/**
 * Validates whether a team can place a bid on the current player.
 * If `bidAmount` is omitted, validates the server-computed `expectedBid`.
 * Returns `{ ok: true, expectedBid }` or `{ ok: false, code: string, reason: string }`.
 */
function validateBid({ team, tournament, player, currentBid, hasBids, highestBidderTeamId, bidAmount }) {
  if (!team || !tournament || !player) {
    return { ok: false, code: 'INVALID_CONTEXT', reason: 'Invalid auction context' };
  }

  if (highestBidderTeamId && String(highestBidderTeamId) === String(team._id || team.id)) {
    return {
      ok: false,
      code: 'ALREADY_HIGHEST_BIDDER',
      reason: 'Aap already highest bidder ho',
    };
  }

  if (Number(team.playersBought) >= Number(tournament.maxSquadSize)) {
    return {
      ok: false,
      code: 'SQUAD_FULL',
      reason: `Team squad full hai (max ${tournament.maxSquadSize} players)`,
    };
  }

  const effectiveBasePrice =
    Number(player.basePrice) > 0 ? Number(player.basePrice) : DEFAULT_BASE_PRICE;
  const expectedBid = getNextValidBid(
    currentBid,
    effectiveBasePrice,
    hasBids,
    tournament.incrementSlabs
  );

  // Server-authoritative bid amount when client doesn't specify one
  const numericBid = bidAmount == null ? expectedBid : Number(bidAmount);

  if (!Number.isFinite(numericBid) || numericBid <= 0) {
    return { ok: false, code: 'INVALID_AMOUNT', reason: 'Invalid bid amount' };
  }

  if (hasBids && numericBid <= currentBid) {
    return {
      ok: false,
      code: 'BID_TOO_LOW',
      reason: `Bid current amount (${currentBid}) se zyada hona chahiye`,
    };
  }

  if (!hasBids && numericBid < effectiveBasePrice) {
    return {
      ok: false,
      code: 'BELOW_BASE_PRICE',
      reason: `Opening bid kam se kam ${effectiveBasePrice} hona chahiye`,
    };
  }

  if (numericBid !== expectedBid) {
    const inc = getIncrementForBid(currentBid, tournament.incrementSlabs);
    if (hasBids && (numericBid - currentBid) % inc !== 0) {
      return {
        ok: false,
        code: 'INVALID_STEP',
        reason: `Bid +${inc} ke step mein hona chahiye (next valid: ${expectedBid})`,
      };
    }
    if (!hasBids && numericBid !== effectiveBasePrice) {
      return {
        ok: false,
        code: 'INVALID_OPENING_BID',
        reason: `Opening bid ${expectedBid} hona chahiye`,
      };
    }
  }

  const maxAllowed = getMaxAllowedBid(team, tournament);
  if (numericBid > Number(team.remainingPurse) || numericBid > maxAllowed) {
    return {
      ok: false,
      code: 'INSUFFICIENT_PURSE',
      reason: 'Purse kam hai — baaki slots ke liye base price balance zaroori hai',
    };
  }

  return { ok: true, expectedBid };
}

module.exports = {
  getIncrementForBid,
  getNextValidBid,
  getMinBasePrice,
  getMaxAllowedBid,
  validateBid,
};
