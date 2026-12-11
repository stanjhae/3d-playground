-- Feedback about one feature, asked beside it (client feedback round,
-- 11 Dec, plan item 5.1): "Draw a garment" asks "Would you use this in your
-- design process, and what would you change?" under the drawing, and the
-- answer goes to public.app_feedback with a topic.
--
-- 1. public.app_feedback.topic: null for the Feedback tab's "How's it
--    going?" (every row so far), a short id for a feature's own question.
--    A topic's answer is words with no rating, so rating may be null there
--    and only there, and its message is required.
-- 2. The browser may now write the topic column (RLS policies unchanged:
--    insert-own signed in, no account signed out, no reads).
-- 3. flp_admin_app_feedback returns the topic and filters by it:
--    p_topic null is every row, 'general' the Feedback tab's, anything else
--    that topic's. The ratings function counts the Feedback tab only
--    (topic rows carry no rating anyway).
--
-- Additive: old clients send no topic and keep working. Not applied by
-- merging: push to beta by hand (`supabase db push`).

alter table public.app_feedback
  add column topic text check (topic is null or topic ~ '^[a-z0-9-]{1,40}$');

alter table public.app_feedback
  alter column rating drop not null;

alter table public.app_feedback
  add constraint app_feedback_rating_or_topic check (rating is not null or (topic is not null and message is not null));

create index app_feedback_topic_idx on public.app_feedback (topic, created_at desc)
  where topic is not null;

grant insert (topic) on public.app_feedback to anon, authenticated;

-- The admin read, with the topic. A new signature, so drop the old one.
drop function public.flp_admin_app_feedback(timestamptz, timestamptz, integer);

create function public.flp_admin_app_feedback(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 100,
  p_topic text default null
)
returns table (
  id uuid,
  created_at timestamptz,
  rating smallint,
  message text,
  route text,
  garment text,
  viewport_width integer,
  viewport_height integer,
  account_id uuid,
  contact_email text,
  topic text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    f.id, f.created_at, f.rating, f.message, f.route, f.garment,
    f.viewport_width, f.viewport_height, f.account_id,
    case when f.contact_ok then u.email::text end,
    f.topic
  from public.app_feedback f
  left join auth.users u on u.id = f.account_id
  where (p_from is null or f.created_at >= p_from) and (p_to is null or f.created_at < p_to)
    and (p_topic is null or (p_topic = 'general' and f.topic is null) or f.topic = p_topic)
  order by f.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 1000)
$$;

revoke all on function public.flp_admin_app_feedback(timestamptz, timestamptz, integer, text) from public, anon, authenticated;
grant execute on function public.flp_admin_app_feedback(timestamptz, timestamptz, integer, text) to service_role;
