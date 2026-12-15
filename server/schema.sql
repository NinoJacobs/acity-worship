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
