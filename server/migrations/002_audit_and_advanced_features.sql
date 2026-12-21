-- Additive Migration 002: Tournament configurable rules, optional player info,
-- audit log, server-side auto-bids, and private team strategy notes.

-- 1. Tournament configurable rule columns (all optional / default OFF)
ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS default_base_price numeric NOT NULL DEFAULT 2000,
  ADD COLUMN IF NOT EXISTS overseas_limit_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_overseas_per_team integer NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS role_requirements_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS role_requirements jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS auto_bid_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bid_extension_window_sec integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bid_extension_add_sec integer NOT NULL DEFAULT 0;

-- 2. Optional player information columns (additive, nullable/defaulted)
ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS nationality text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_overseas boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS batting_stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS bowling_stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS recent_performance text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS previous_auction_price numeric NULL,
  ADD COLUMN IF NOT EXISTS strengths text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS weaknesses text NOT NULL DEFAULT '';

-- 3. Auction Audit Log (tracks undo, revert, manual sold/unsold, skip)
CREATE TABLE IF NOT EXISTS public.auction_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  actor_user_id uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  actor_name text NOT NULL DEFAULT 'System',
  action text NOT NULL,
  player_id uuid NULL REFERENCES public.players(id) ON DELETE SET NULL,
  team_id uuid NULL REFERENCES public.teams(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auction_audit_log_tournament
  ON public.auction_audit_log(tournament_id, created_at DESC);

ALTER TABLE public.auction_audit_log ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'auction_audit_log' AND policyname = 'auction_audit_log_read'
  ) THEN
    CREATE POLICY auction_audit_log_read ON public.auction_audit_log
      FOR SELECT USING (true);
  END IF;
END $$;

-- 4. Server-side Auto-Bids (per tournament + player + team)
CREATE TABLE IF NOT EXISTS public.auction_auto_bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  max_amount numeric NOT NULL CHECK (max_amount > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tournament_id, player_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_auction_auto_bids_active
  ON public.auction_auto_bids(tournament_id, player_id, is_active);

ALTER TABLE public.auction_auto_bids ENABLE ROW LEVEL SECURITY;

-- 5. Private Team Strategy Notes & Shortlist (only visible to owning team)
CREATE TABLE IF NOT EXISTS public.team_strategy_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  is_shortlisted boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '',
  max_ceiling numeric NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tournament_id, team_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_team_strategy_lookup
  ON public.team_strategy_notes(tournament_id, team_id);

ALTER TABLE public.team_strategy_notes ENABLE ROW LEVEL SECURITY;
