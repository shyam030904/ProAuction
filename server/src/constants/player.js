const SPORT_ROLES = {
  cricket: ['Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper'],
  football: ['Goalkeeper', 'Defender', 'Midfielder', 'Forward'],
  kabaddi: ['Raider', 'Defender', 'All-rounder'],
  volleyball: ['Setter', 'Spiker', 'Blocker', 'Libero'],
  other: ['Player'],
};

const PLAYER_ROLES = Array.from(new Set(Object.values(SPORT_ROLES).flat()));
const PLAYER_STATUSES = ['registered', 'approved', 'in-auction', 'sold', 'unsold'];

function getRolesForSport(sport) {
  const key = String(sport || '').trim().toLowerCase();
  return SPORT_ROLES[key] || SPORT_ROLES.other;
}

module.exports = { SPORT_ROLES, PLAYER_ROLES, PLAYER_STATUSES, getRolesForSport };
