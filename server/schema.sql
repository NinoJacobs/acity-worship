CREATE TABLE IF NOT EXISTS public.acity_workspace (
  id text PRIMARY KEY CHECK (id = 'acity'),
  revision bigint NOT NULL DEFAULT 0,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.acity_workspace(id, data)
VALUES ('acity', '{"version":2,"users":[],"services":[],"activity":[]}')
ON CONFLICT (id) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.acity_request_limits (
  user_id text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  requests integer NOT NULL DEFAULT 1
);
REVOKE ALL ON public.acity_workspace, public.acity_request_limits FROM PUBLIC;

CREATE TABLE IF NOT EXISTS public.acity_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  view_name text NOT NULL DEFAULT 'overview',
  service_id text,
  admin_only boolean NOT NULL DEFAULT false,
  dedupe_key text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  pushed_at timestamptz,
  push_attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(recipient_id,dedupe_key)
);
CREATE INDEX IF NOT EXISTS acity_notifications_inbox ON public.acity_notifications(recipient_id,created_at DESC);
CREATE INDEX IF NOT EXISTS acity_notifications_outbox ON public.acity_notifications(next_attempt_at) WHERE pushed_at IS NULL AND push_attempts < 3;
CREATE TABLE IF NOT EXISTS public.acity_push_subscriptions (
  endpoint text PRIMARY KEY,
  user_id uuid NOT NULL,
  subscription jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS acity_push_subscriptions_user ON public.acity_push_subscriptions(user_id);
REVOKE ALL ON public.acity_notifications, public.acity_push_subscriptions FROM PUBLIC;

-- PraiseCharts authorization is per individual Acity user, never shared church tokens.
CREATE TABLE IF NOT EXISTS public.acity_praisecharts_connections (
  user_id uuid PRIMARY KEY,
  encrypted_token text NOT NULL,
  connected_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.acity_praisecharts_pending (
  user_id uuid PRIMARY KEY,
  token_hash text NOT NULL,
  binding_hash text NOT NULL,
  encrypted_token text NOT NULL,
  expires_at timestamptz NOT NULL
);
REVOKE ALL ON public.acity_praisecharts_connections, public.acity_praisecharts_pending FROM PUBLIC;
