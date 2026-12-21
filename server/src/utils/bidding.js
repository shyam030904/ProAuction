const auctionConfig = require('../config/auctionConfig');

const DEFAULT_BASE_PRICE = auctionConfig.BASE_PRICE;
const DEFAULT_INCREMENT_SLABS = auctionConfig.INCREMENT_SLABS;

function getIncrementForBid(currentAmount, slabs = []) {
  const effectiveSlabs =
    Array.isArray(slabs) && slabs.length > 0 ? slabs : DEFAULT_INCREMENT_SLABS;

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

function getNextValidBid(currentBid, basePrice, hasBids, slabs = []) {
  if (!hasBids) {
    const opening = Number(basePrice);
    return Number.isFinite(opening) && opening > 0 ? opening : DEFAULT_BASE_PRICE;
  }
  const inc = getIncrementForBid(Number(currentBid), slabs);
  return Number(currentBid) + inc;
}

function getMinBasePrice(tournament) {
  if (tournament?.defaultBasePrice != null && Number(tournament.defaultBasePrice) > 0) {
    return Number(tournament.defaultBasePrice);
  }
  const cats = tournament?.basePriceCategories || [];
  if (!cats.length) return DEFAULT_BASE_PRICE;
  const prices = cats.map((c) => Number(c.price)).filter((p) => Number.isFinite(p) && p > 0);
  return prices.length ? Math.min(...prices) : DEFAULT_BASE_PRICE;
}

/**
 * Computes the maximum amount a team is legally allowed to bid right now
 * while still keeping enough purse to fill remaining minimum squad slots:
 *   purse_left_after_bid >= (min_squad_size - players_bought - 1) * base_price
 */
function getMaxAllowedBid(team, tournament) {
  const remainingPurse = Number(team.remainingPurse) || 0;
  const playersBought = Number(team.playersBought) || 0;
  const maxSquadSize = Number(tournament.maxSquadSize);
  const minSquadSize = Number(tournament.minSquadSize || maxSquadSize || 1);
  const baseReserveUnit = getMinBasePrice(tournament);

  if (Number.isFinite(maxSquadSize) && maxSquadSize > 0 && playersBought >= maxSquadSize) {
    return 0;
  }

  const playersStillNeeded = Math.max(1, minSquadSize - playersBought);
  const reservedPurse = (playersStillNeeded - 1) * baseReserveUnit;
  return Math.max(0, remainingPurse - reservedPurse);
}

/**
 * Validates whether a team can place a bid on the current player.
 * Checks: highest bidder, squad full, optional overseas limit, optional role requirements,
 * exact increment step, and purse safety reserve.
 */
function validateBid({
  team,
  tournament,
  player,
  currentBid,
  hasBids,
  highestBidderTeamId,
  bidAmount,
  teamSquadPlayers = null,
}) {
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

  // Optional: Overseas player limit check
  if (tournament.overseasLimitEnabled && player.isOverseas && Array.isArray(teamSquadPlayers)) {
    const currentOverseas = teamSquadPlayers.filter((p) => Boolean(p.isOverseas)).length;
    const maxOverseas = Number(tournament.maxOverseasPerTeam || 4);
    if (currentOverseas >= maxOverseas) {
      return {
        ok: false,
        code: 'OVERSEAS_LIMIT_REACHED',
        reason: `Overseas limit full hai (max ${maxOverseas} overseas players)`,
      };
    }
  }

  // Optional: Role requirements check (ensure buying this player leaves enough slots for required roles)
  if (
    tournament.roleRequirementsEnabled &&
    tournament.roleRequirements &&
    Array.isArray(teamSquadPlayers)
  ) {
    const reqs = tournament.roleRequirements;
    const maxSquad = Number(tournament.maxSquadSize || 12);
    const remainingSlotsAfterThis = Math.max(0, maxSquad - (Number(team.playersBought) + 1));

    let deficitAfterThis = 0;
    for (const [roleName, minCountRaw] of Object.entries(reqs)) {
      const minCount = Number(minCountRaw || 0);
      if (minCount <= 0) continue;
      const haveCount =
        teamSquadPlayers.filter(
          (p) => String(p.role || '').toLowerCase() === roleName.toLowerCase()
        ).length + (String(player.role || '').toLowerCase() === roleName.toLowerCase() ? 1 : 0);
      if (haveCount < minCount) {
        deficitAfterThis += minCount - haveCount;
      }
    }

    if (deficitAfterThis > remainingSlotsAfterThis) {
      return {
        ok: false,
        code: 'ROLE_REQUIREMENT_CONFLICT',
        reason: `Role requirement poori karne ke liye ${deficitAfterThis} slots chahiye, sirf ${remainingSlotsAfterThis} bachenge`,
      };
    }
  }

  const tournamentBase = getMinBasePrice(tournament);
  const effectiveBasePrice =
    Number(player.basePrice) > 0 ? Number(player.basePrice) : tournamentBase;
  const expectedBid = getNextValidBid(
    currentBid,
    effectiveBasePrice,
    hasBids,
    tournament.incrementSlabs
  );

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
