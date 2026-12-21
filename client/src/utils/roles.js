export const SPORT_ROLES = {
  cricket: ['Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper'],
  football: ['Goalkeeper', 'Defender', 'Midfielder', 'Forward'],
  kabaddi: ['Raider', 'Defender', 'All-rounder'],
  volleyball: ['Setter', 'Spiker', 'Blocker', 'Libero'],
  other: ['Player'],
};

export function getRolesForSport(sport) {
  const key = String(sport || '').trim().toLowerCase();
  return SPORT_ROLES[key] || SPORT_ROLES.other;
}
