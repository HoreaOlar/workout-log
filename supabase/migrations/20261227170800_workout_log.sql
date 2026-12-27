-- One row per logged set (or run, or hold). Rows without an exercise are notes the app keeps
-- about a day, such as "workout finished" or "exported to Strava".
create table public.sets (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  day        date        not null,
  id         text        not null check (id ~ '^[A-Za-z0-9_-]{1,60}$'),
  exercise   text        check (char_length(exercise) between 1 and 60),
  kind       text        check (kind in ('w', 'h', 'c')),              -- w weight and reps, h hold, c cardio
  a          numeric     check (a between 0 and 1000000),              -- kg | seconds | minutes
  b          numeric     check (b between 0 and 1000000),              -- reps | unused | km
  logged_at  bigint      not null default 0,                           -- milliseconds on the person's own clock
  deleted    boolean     not null default false,                       -- kept so other devices learn about it
  updated_at timestamptz not null default now(),
  primary key (user_id, day, id),
  check (exercise is null or (kind is not null and a is not null and b is not null))
);
create index sets_sync on public.sets (user_id, updated_at, day, id);

create function public.sets_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger sets_touch before insert or update on public.sets
  for each row execute function public.sets_touch();

-- Each person can reach only their own rows. Signed-out visitors can reach nothing.
alter table public.sets enable row level security;
revoke all on public.sets from anon, authenticated;
grant select, insert, update, delete on public.sets to authenticated;
create policy "own sets" on public.sets for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Lets a signed-in person delete their own account. Their sets go with it (on delete cascade).
create function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
