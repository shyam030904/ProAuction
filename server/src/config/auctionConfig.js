/**
 * Central configuration for live auction rules.
 * Change increment steps, base price, or timer defaults in this single file.
 */
module.exports = {
  // Every player starts at this base price unless overridden
  BASE_PRICE: 2000,

  // Bid increment slabs:
  // Up to 30,000 -> +1,000 per bid; at/above 30,000 -> +5,000 per bid
  INCREMENT_SLABS: [
    { upTo: 30000, increment: 1000 },
    { upTo: null, increment: 5000 },
  ],

  // Default countdown per player in seconds (can also be overridden per tournament)
  DEFAULT_BID_TIMER_SECONDS: 20,

  // Slideshow duration per player card before bidding opens (ms)
  SLIDESHOW_CARD_MS: 1800,
  SLIDESHOW_MAX_CARDS: 12,

  // Per-socket bid rate limit (1 bid per 500ms)
  BID_RATE_LIMIT_MS: 500,

  // Category display order when organizer picks "category" mode
  CATEGORY_ORDER: ['Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper'],
};
