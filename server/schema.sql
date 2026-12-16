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

-- Private imported service files. Browser access is authorized against the live
-- service and membership on every request; no files are published to Pages.
CREATE TABLE IF NOT EXISTS public.acity_service_chart_imports (
  arrangement_id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','working','ready','failed')),
  manifest jsonb,
  error text,
  lease_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.acity_service_chart_files (
  arrangement_id text NOT NULL REFERENCES public.acity_service_chart_imports(arrangement_id) ON DELETE CASCADE,
  key_name text NOT NULL,
  file_id text NOT NULL,
  name text NOT NULL DEFAULT 'Chart',
  filename text NOT NULL,
  content_type text NOT NULL CHECK(content_type IN ('application/pdf','application/zip')),
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(arrangement_id,key_name,file_id)
);
REVOKE ALL ON public.acity_service_chart_imports,public.acity_service_chart_files FROM PUBLIC;

-- Private bearer links: raw subscription tokens are returned once, only hashes persist.
CREATE TABLE IF NOT EXISTS public.acity_calendar_subscriptions (
 user_id uuid PRIMARY KEY, token_hash text UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.acity_google_calendar_pending (
 user_id uuid PRIMARY KEY, state_hash text NOT NULL, verifier text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS public.acity_google_calendars (
 user_id uuid PRIMARY KEY, encrypted_token text NOT NULL, calendar_id text, events jsonb NOT NULL DEFAULT '{}',
 last_synced_at timestamptz, last_error text
);
REVOKE ALL ON public.acity_calendar_subscriptions,public.acity_google_calendar_pending,public.acity_google_calendars FROM PUBLIC;

CREATE TABLE IF NOT EXISTS public.acity_privacy_acknowledgements (
 user_id uuid NOT NULL, version text NOT NULL, acknowledged_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,version)
);
CREATE TABLE IF NOT EXISTS public.acity_privacy_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid, kind text NOT NULL CHECK(kind IN ('access','correction','deletion','objection')),
 message text NOT NULL, status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','completed','rejected')),
 response text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.acity_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor_id uuid,action text NOT NULL,target text,details jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.acity_privacy_policy (
 id text PRIMARY KEY CHECK(id='acity'),settings jsonb NOT NULL DEFAULT '{"enabled":false,"notificationDays":90,"inactiveDays":365,"serviceDays":730,"auditDays":730}',approved_by uuid,approved_at timestamptz
);
INSERT INTO public.acity_privacy_policy(id) VALUES('acity') ON CONFLICT DO NOTHING;
REVOKE ALL ON public.acity_privacy_acknowledgements,public.acity_privacy_requests,public.acity_audit,public.acity_privacy_policy FROM PUBLIC;
CREATE TABLE IF NOT EXISTS public.acity_privacy_seen(user_id uuid PRIMARY KEY,last_seen_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON public.acity_privacy_seen FROM PUBLIC;
