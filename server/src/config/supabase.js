const { createClient } = require('@supabase/supabase-js');
const env = require('./env');

if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
  console.warn(
    '[Supabase] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing. Set SUPABASE_SERVICE_ROLE_KEY in server/.env before running API queries.'
  );
}

const supabase = createClient(
  env.supabaseUrl || 'https://dygolyypleqjogpzhtch.supabase.co',
  env.supabaseServiceRoleKey || 'missing-service-role-key',
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

function mapTournament(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    name: row.name,
    sport: row.sport,
    logo: row.logo || '',
    date: row.date,
    venue: row.venue,
    totalTeams: row.total_teams != null ? Number(row.total_teams) : 8,
    totalPlayers: row.total_players != null ? Number(row.total_players) : 80,
    teamPurse: Number(row.team_purse),
    minSquadSize: Number(row.min_squad_size),
    maxSquadSize: Number(row.max_squad_size),
    basePriceCategories: row.base_price_categories || [],
    incrementSlabs: row.increment_slabs || [],
    bidTimerSeconds: Number(row.bid_timer_seconds),
    defaultBasePrice: row.default_base_price != null ? Number(row.default_base_price) : 2000,
    overseasLimitEnabled: Boolean(row.overseas_limit_enabled),
    maxOverseasPerTeam: row.max_overseas_per_team != null ? Number(row.max_overseas_per_team) : 4,
    roleRequirementsEnabled: Boolean(row.role_requirements_enabled),
    roleRequirements: row.role_requirements || {},
    autoBidEnabled: Boolean(row.auto_bid_enabled),
    bidExtensionWindowSec: row.bid_extension_window_sec != null ? Number(row.bid_extension_window_sec) : 0,
    bidExtensionAddSec: row.bid_extension_add_sec != null ? Number(row.bid_extension_add_sec) : 0,
    isActive: Boolean(row.is_active),
    captainRegToken: row.captain_reg_token || null,
    captainRegOpen: row.captain_reg_open !== false,
    playerRegToken: row.player_reg_token || null,
    playerRegOpen: row.player_reg_open !== false,
    captainsCompletedAt: row.captains_completed_at || null,
    playersCompletedAt: row.players_completed_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapUser(row, includePasswordHash = false) {
  if (!row) return null;
  const user = {
    _id: row.id,
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    teamId: row.team_id || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (includePasswordHash) {
    user.passwordHash = row.password_hash;
  }
  return user;
}

function mapTeam(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    tournamentId: row.tournament_id,
    name: row.name,
    shortName: row.short_name,
    logo: row.logo || '',
    color: row.color || '#0ea5e9',
    ownerName: row.owner_name || '',
    ownerEmail: row.owner_email || '',
    ownerUserId: row.owner_user_id || null,
    captainPhoto: row.captain_photo || '',
    captainRole: row.captain_role || '',
    registeredViaLink: Boolean(row.registered_via_link),
    totalPurse: Number(row.total_purse),
    remainingPurse: Number(row.remaining_purse),
    playersBought: Number(row.players_bought || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPlayer(row) {
  if (!row) return null;
  const soldTeam = row.sold_to_team ? mapTeam(row.sold_to_team) : null;
  return {
    _id: row.id,
    id: row.id,
    tournamentId: row.tournament_id,
    name: row.name,
    photo: row.photo || '',
    role: row.role,
    age: Number(row.age),
    area: row.area,
    phone: row.phone,
    category: row.category,
    basePrice: Number(row.base_price),
    status: row.status,
    soldPrice: row.sold_price != null ? Number(row.sold_price) : null,
    soldToTeamId: soldTeam || row.sold_to_team_id || null,
    soldAt: row.sold_at || null,
    notes: row.notes || '',
    nationality: row.nationality || '',
    isOverseas: Boolean(row.is_overseas),
    battingStats: row.batting_stats || {},
    bowlingStats: row.bowling_stats || {},
    recentPerformance: row.recent_performance || '',
    previousAuctionPrice: row.previous_auction_price != null ? Number(row.previous_auction_price) : null,
    strengths: row.strengths || '',
    weaknesses: row.weaknesses || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapBid(row) {
  if (!row) return null;
  const team = row.team ? mapTeam(row.team) : null;
  return {
    _id: row.id,
    id: row.id,
    tournamentId: row.tournament_id,
    playerId: row.player_id,
    teamId: team || row.team_id,
    userId: row.user_id || null,
    amount: Number(row.amount),
    round: Number(row.round || 1),
    timestamp: row.timestamp,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAuctionState(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    tournamentId: row.tournament_id,
    currentPlayerId: row.current_player ? mapPlayer(row.current_player) : row.current_player_id || null,
    currentBid: Number(row.current_bid || 0),
    highestBidderTeamId: row.highest_bidder_team
      ? mapTeam(row.highest_bidder_team)
      : row.highest_bidder_team_id || null,
    timerEndsAt: row.timer_ends_at || null,
    remainingMsOnPause: row.remaining_ms_on_pause != null ? Number(row.remaining_ms_on_pause) : null,
    status: row.status,
    lastOutcome: row.last_outcome || null,
    version: Number(row.version || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapInviteLink(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    tournamentId: row.tournament ? mapTournament(row.tournament) : row.tournament_id,
    teamId: row.team ? mapTeam(row.team) : row.team_id,
    token: row.token,
    invitedEmail: row.invited_email || '',
    createdBy: row.created_by,
    status: row.status,
    claimedByName: row.claimed_by_name || null,
    claimedSessionId: row.claimed_session_id || null,
    claimedAt: row.claimed_at || null,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function throwIfError(error) {
  if (error) {
    const err = new Error(error.message || 'Database error');
    err.code = error.code;
    err.details = error.details;
    throw err;
  }
}

module.exports = {
  supabase,
  mapTournament,
  mapUser,
  mapTeam,
  mapPlayer,
  mapBid,
  mapAuctionState,
  mapInviteLink,
  throwIfError,
};
