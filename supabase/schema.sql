-- COVERKULT schema. Run in Supabase SQL editor.
create table profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text, bio text, avatar_url text,
  plan text not null default 'free' check (plan in ('free','pro')),
  created_at timestamptz default now()
);
create table tracks (
  id uuid primary key default gen_random_uuid(),
  artist_id uuid not null references profiles on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text, genre text not null,
  audio_path text not null, cover_path text,
  duration_sec int, play_count int not null default 0,
  published boolean not null default true,
  created_at timestamptz default now()
);
create table likes (user_id uuid references profiles on delete cascade, track_id uuid references tracks on delete cascade, created_at timestamptz default now(), primary key (user_id, track_id));
create table saves (like public.likes including all);
alter table saves add foreign key (user_id) references profiles on delete cascade;
alter table saves add foreign key (track_id) references tracks on delete cascade;
create table follows (follower_id uuid references profiles on delete cascade, followee_id uuid references profiles on delete cascade, created_at timestamptz default now(), primary key (follower_id, followee_id), check (follower_id <> followee_id));
create table comments (id uuid primary key default gen_random_uuid(), track_id uuid not null references tracks on delete cascade, user_id uuid not null references profiles on delete cascade, body text not null check (char_length(body) between 1 and 500), created_at timestamptz default now());
create table playlists (id uuid primary key default gen_random_uuid(), owner_id uuid not null references profiles on delete cascade, name text not null, is_public boolean default false, created_at timestamptz default now());
create table playlist_tracks (playlist_id uuid references playlists on delete cascade, track_id uuid references tracks on delete cascade, position int not null default 0, primary key (playlist_id, track_id));
create table listening_history (id bigint generated always as identity primary key, user_id uuid not null references profiles on delete cascade, track_id uuid not null references tracks on delete cascade, played_at timestamptz default now());

-- Profile auto-creation on signup
create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, username, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'username', 'user_' || substr(new.id::text,1,8)), coalesce(new.raw_user_meta_data->>'username','New artist'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Users must not self-upgrade to Pro (only service role / webhook may change plan)
create function protect_plan() returns trigger language plpgsql as $$
begin
  if new.plan is distinct from old.plan and coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'plan can only be changed by the billing backend';
  end if;
  return new;
end $$;
create trigger profiles_protect_plan before update on profiles for each row execute function protect_plan();

-- Play counter via RPC (clients cannot edit tracks.play_count directly)
create function register_play(p_track uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update tracks set play_count = play_count + 1 where id = p_track and published;
  if auth.uid() is not null then insert into listening_history (user_id, track_id) values (auth.uid(), p_track); end if;
end $$;

-- RLS
alter table profiles enable row level security;
alter table tracks enable row level security;
alter table likes enable row level security;
alter table saves enable row level security;
alter table follows enable row level security;
alter table comments enable row level security;
alter table playlists enable row level security;
alter table playlist_tracks enable row level security;
alter table listening_history enable row level security;

create policy "profiles readable" on profiles for select using (true);
create policy "profile update own" on profiles for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "tracks read published or own" on tracks for select using (published or artist_id = auth.uid());
create policy "tracks insert own" on tracks for insert with check (artist_id = auth.uid());
create policy "tracks update own" on tracks for update using (artist_id = auth.uid()) with check (artist_id = auth.uid());
create policy "tracks delete own" on tracks for delete using (artist_id = auth.uid());

create policy "likes read" on likes for select using (true);
create policy "likes own write" on likes for insert with check (user_id = auth.uid());
create policy "likes own delete" on likes for delete using (user_id = auth.uid());
create policy "saves own all" on saves for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "follows read" on follows for select using (true);
create policy "follows own write" on follows for insert with check (follower_id = auth.uid());
create policy "follows own delete" on follows for delete using (follower_id = auth.uid());

create policy "comments read" on comments for select using (true);
create policy "comments insert own" on comments for insert with check (user_id = auth.uid());
create policy "comments delete own or track owner" on comments for delete using (
  user_id = auth.uid() or exists (select 1 from tracks t where t.id = track_id and t.artist_id = auth.uid()));

create policy "playlists read public or own" on playlists for select using (is_public or owner_id = auth.uid());
create policy "playlists own write" on playlists for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "playlist_tracks read" on playlist_tracks for select using (exists (select 1 from playlists p where p.id = playlist_id and (p.is_public or p.owner_id = auth.uid())));
create policy "playlist_tracks own write" on playlist_tracks for all using (exists (select 1 from playlists p where p.id = playlist_id and p.owner_id = auth.uid())) with check (exists (select 1 from playlists p where p.id = playlist_id and p.owner_id = auth.uid()));
create policy "history own" on listening_history for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Storage: files live under <user_id>/<filename>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('audio','audio',true, 104857600, array['audio/mpeg','audio/wav','audio/x-wav','audio/flac','audio/ogg','audio/mp4','audio/aac']),
 ('covers','covers',true, 5242880, array['image/jpeg','image/png','image/webp']),
 ('avatars','avatars',true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy "media public read" on storage.objects for select using (bucket_id in ('audio','covers','avatars'));
create policy "media own upload" on storage.objects for insert to authenticated with check (bucket_id in ('audio','covers','avatars') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media own update" on storage.objects for update to authenticated using ((storage.foldername(name))[1] = auth.uid()::text);
create policy "media own delete" on storage.objects for delete to authenticated using ((storage.foldername(name))[1] = auth.uid()::text);
