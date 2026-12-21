-- Live Auction Room Migration: auction_state, auction_bids, and atomic sale/revert RPCs
-- Preserves all existing tables (tournaments, teams, players, users, invite_links, auction_states, bids)

CREATE TABLE IF NOT EXISTS public.auction_state (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL UNIQUE REFERENCES public.tournaments(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started', 'slideshow', 'running', 'paused', 'finished')),
  order_mode text NOT NULL DEFAULT 'category'
    CHECK (order_mode IN ('category', 'random')),
  player_queue jsonb NOT NULL DEFAULT '[]'::jsonb,
  current_player_id uuid NULL REFERENCES public.players(id) ON DELETE SET NULL,
  current_bid numeric NOT NULL DEFAULT 0 CHECK (current_bid >= 0),
  highest_bidder_team_id uuid NULL REFERENCES public.teams(id) ON DELETE SET NULL,
  timer_ends_at timestamptz NULL,
  remaining_ms_on_pause integer NULL,
  bid_sequence integer NOT NULL DEFAULT 0,
  last_outcome jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auction_state_status
  ON public.auction_state(status);

CREATE TABLE IF NOT EXISTS public.auction_bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  client_bid_id text NULL,
  sequence integer NOT NULL,
  amount numeric NOT NULL CHECK (amount >= 0),
  round integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_auction_bids_idempotency
  ON public.auction_bids(tournament_id, client_bid_id)
  WHERE client_bid_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_auction_bids_lookup
  ON public.auction_bids(tournament_id, player_id, sequence DESC);

ALTER TABLE public.auction_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_bids ENABLE ROW LEVEL SECURITY;

-- Public read policies (writes are performed strictly by the backend service role)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'auction_state' AND policyname = 'auction_state_public_read'
  ) THEN
    CREATE POLICY auction_state_public_read ON public.auction_state
      FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'auction_bids' AND policyname = 'auction_bids_public_read'
  ) THEN
    CREATE POLICY auction_bids_public_read ON public.auction_bids
      FOR SELECT USING (true);
  END IF;
END $$;

-- Atomic transaction: finalize a player sale (deduct purse, increment squad, mark player sold)
CREATE OR REPLACE FUNCTION public.finalize_player_sale(
  p_tournament_id uuid,
  p_player_id uuid,
  p_team_id uuid,
  p_amount numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_player public.players%ROWTYPE;
  v_team public.teams%ROWTYPE;
  v_tournament public.tournaments%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  SELECT * INTO v_tournament
  FROM public.tournaments
  WHERE id = p_tournament_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament not found';
  END IF;

  SELECT * INTO v_player
  FROM public.players
  WHERE id = p_player_id AND tournament_id = p_tournament_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found in this tournament';
  END IF;

  IF v_player.status = 'sold' THEN
    RAISE EXCEPTION 'Player is already sold';
  END IF;

  SELECT * INTO v_team
  FROM public.teams
  WHERE id = p_team_id AND tournament_id = p_tournament_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team not found in this tournament';
  END IF;

  IF v_team.players_bought >= v_tournament.max_squad_size THEN
    RAISE EXCEPTION 'Team squad is already full';
  END IF;

  IF v_team.remaining_purse < p_amount THEN
    RAISE EXCEPTION 'Insufficient remaining purse for team %', v_team.name;
  END IF;

  UPDATE public.teams
  SET
    remaining_purse = remaining_purse - p_amount,
    players_bought = players_bought + 1,
    updated_at = v_now
  WHERE id = p_team_id
  RETURNING * INTO v_team;

  UPDATE public.players
  SET
    status = 'sold',
    sold_price = p_amount,
    sold_to_team_id = p_team_id,
    sold_at = v_now,
    updated_at = v_now
  WHERE id = p_player_id
  RETURNING * INTO v_player;

  RETURN jsonb_build_object(
    'player_id', v_player.id,
    'team_id', v_team.id,
    'remaining_purse', v_team.remaining_purse,
    'players_bought', v_team.players_bought,
    'sold_price', v_player.sold_price,
    'sold_at', v_player.sold_at
  );
END;
$$;

-- Atomic transaction: revert a sold player back to approved queue & refund team purse
CREATE OR REPLACE FUNCTION public.revert_player_sale(
  p_tournament_id uuid,
  p_player_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_player public.players%ROWTYPE;
  v_team public.teams%ROWTYPE;
  v_refund numeric;
  v_now timestamptz := now();
BEGIN
  SELECT * INTO v_player
  FROM public.players
  WHERE id = p_player_id AND tournament_id = p_tournament_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found in this tournament';
  END IF;

  IF v_player.status <> 'sold' OR v_player.sold_to_team_id IS NULL THEN
    RAISE EXCEPTION 'Player is not currently sold';
  END IF;

  v_refund := COALESCE(v_player.sold_price, 0);

  SELECT * INTO v_team
  FROM public.teams
  WHERE id = v_player.sold_to_team_id AND tournament_id = p_tournament_id
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.teams
    SET
      remaining_purse = remaining_purse + v_refund,
      players_bought = GREATEST(0, players_bought - 1),
      updated_at = v_now
    WHERE id = v_team.id
    RETURNING * INTO v_team;
  END IF;

  UPDATE public.players
  SET
    status = 'approved',
    sold_price = NULL,
    sold_to_team_id = NULL,
    sold_at = NULL,
    updated_at = v_now
  WHERE id = p_player_id
  RETURNING * INTO v_player;

  RETURN jsonb_build_object(
    'player_id', v_player.id,
    'team_id', v_team.id,
    'refunded_amount', v_refund,
    'remaining_purse', v_team.remaining_purse,
    'players_bought', v_team.players_bought
  );
END;
$$;
