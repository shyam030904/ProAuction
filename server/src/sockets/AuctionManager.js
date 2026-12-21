const { supabase, throwIfError } = require('../config/supabase');
const AuctionSession = require('./AuctionSession');

/**
 * Manages isolated AuctionSession instances keyed by tournamentId.
 * Guarantees zero cross-tournament state sharing or event leakage.
 */
class AuctionManager {
  constructor() {
    /** @type {Map<string, AuctionSession>} */
    this.sessions = new Map();
    this.io = null;
  }

  setIO(io) {
    this.io = io;
    for (const session of this.sessions.values()) {
      session.io = io;
    }
  }

  getSession(tournamentId) {
    const key = String(tournamentId);
    let session = this.sessions.get(key);
    if (!session) {
      session = new AuctionSession(key, this.io);
      this.sessions.set(key, session);
    }
    return session;
  }

  hasSession(tournamentId) {
    return this.sessions.has(String(tournamentId));
  }

  destroySession(tournamentId) {
    const key = String(tournamentId);
    const session = this.sessions.get(key);
    if (session) {
      session.destroy();
      this.sessions.delete(key);
    }
  }

  destroyAll() {
    for (const session of this.sessions.values()) {
      session.destroy();
    }
    this.sessions.clear();
  }

  /**
   * Rebuilds all active (running / paused / slideshow) auctions from Supabase on server boot.
   */
  async restoreFromDatabase() {
    const { data: activeRows, error } = await supabase
      .from('auction_state')
      .select('tournament_id, status')
      .in('status', ['running', 'paused', 'slideshow']);
    throwIfError(error);

    for (const row of activeRows || []) {
      const session = this.getSession(row.tournament_id);
      await session.restoreOnBoot().catch((err) => {
        console.warn(
          `[AuctionManager] Failed to restore session ${row.tournament_id}:`,
          err.message
        );
      });
    }

    return (activeRows || []).length;
  }
}

module.exports = new AuctionManager();
