const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getIncrementForBid,
  getNextValidBid,
  getMinBasePrice,
  getMaxAllowedBid,
  validateBid,
} = require('../src/utils/bidding');

test('default base price is 2000 and default increments are +1000 until 30,000, then +5000', () => {
  assert.equal(getMinBasePrice({}), 2000);
  assert.equal(getMinBasePrice({ basePriceCategories: [] }), 2000);

  // Opening bid defaults to 2000 when player basePrice is unset
  assert.equal(getNextValidBid(0, undefined, false), 2000);
  assert.equal(getNextValidBid(0, null, false), 2000);

  // Default increments: +1000 until 30,000, then +5000 at/above 30,000
  assert.equal(getIncrementForBid(2000), 1000);
  assert.equal(getIncrementForBid(29000), 1000);
  assert.equal(getNextValidBid(29000, 2000, true), 30000);

  assert.equal(getIncrementForBid(30000), 5000);
  assert.equal(getNextValidBid(30000, 2000, true), 35000);

  // Exhausted custom slabs fall back to last slab increment
  assert.equal(getIncrementForBid(35000, [{ upTo: 10000, increment: 1000 }]), 1000);

  // Custom slabs still work when within range
  assert.equal(getIncrementForBid(5000, [{ upTo: 10000, increment: 1000 }, { upTo: null, increment: 3000 }]), 1000);
  assert.equal(getIncrementForBid(15000, [{ upTo: 10000, increment: 1000 }, { upTo: null, increment: 3000 }]), 3000);
});

test('purse 100000, 5 players needed, first player: maxBid is 92000', () => {
  const team = {
    _id: 'team-1',
    remainingPurse: 100000,
    playersBought: 0,
  };
  const tournament = {
    minSquadSize: 5,
    maxSquadSize: 10,
    incrementSlabs: [],
  };

  assert.equal(getMaxAllowedBid(team, tournament), 92000);
});

test('bid of 95000 with maxBid 92000 is rejected with "Not enough purse to complete your team"', () => {
  const team = {
    _id: 'team-1',
    remainingPurse: 100000,
    playersBought: 0,
  };
  const tournament = {
    minSquadSize: 5,
    maxSquadSize: 10,
    incrementSlabs: [],
  };
  const player = {
    _id: 'player-1',
    basePrice: 2000,
  };

  const result = validateBid({
    team,
    tournament,
    player,
    currentBid: 90000,
    hasBids: true,
    highestBidderTeamId: 'team-2',
    bidAmount: 95000,
  });

  assert.equal(result.ok, false);
  assert.equal(result.code, 'INSUFFICIENT_PURSE');
  assert.match(result.reason, /Purse kam hai/i);
});

test('captain with a full squad has maxBid 0 and cannot bid', () => {
  const team = {
    _id: 'team-1',
    remainingPurse: 50000,
    playersBought: 10,
  };
  const tournament = {
    minSquadSize: 5,
    maxSquadSize: 10,
    incrementSlabs: [],
  };
  const player = {
    _id: 'player-1',
    basePrice: 2000,
  };

  assert.equal(getMaxAllowedBid(team, tournament), 0);

  const result = validateBid({
    team,
    tournament,
    player,
    currentBid: 2000,
    hasBids: false,
    highestBidderTeamId: null,
    bidAmount: 2000,
  });

  assert.equal(result.ok, false);
  assert.match(result.reason, /squad full/i);
});

test('last player needed: maxBid equals the full remaining purse', () => {
  const team = {
    _id: 'team-1',
    remainingPurse: 45000,
    playersBought: 4,
  };
  const tournament = {
    minSquadSize: 5,
    maxSquadSize: 10,
    incrementSlabs: [],
  };
  const player = {
    _id: 'player-1',
    basePrice: 2000,
  };

  assert.equal(getMaxAllowedBid(team, tournament), 45000);

  const validLastBid = validateBid({
    team,
    tournament,
    player,
    currentBid: 40000,
    hasBids: true,
    highestBidderTeamId: 'team-2',
    bidAmount: 45000,
  });
  assert.equal(validLastBid.ok, true);
});
