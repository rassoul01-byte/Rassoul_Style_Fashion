-- =====================================================================
-- Rassoul Style — schéma Supabase
-- À exécuter une seule fois dans Supabase › SQL Editor › New query.
-- Le script peut être relancé sans danger (il ne supprime aucune donnée).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Administrateurs : seuls les comptes listés ici peuvent modifier le site
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- La fonction de contrôle est dans un schéma « private », non exposé par l'API.
create schema if not exists private;
grant usage on schema private to anon, authenticated;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Produits
--    Un produit peut avoir plusieurs photos. Chaque photo est un « modèle »
--    que le client final choisit avant d'ajouter au panier.
--    price = null  →  « Prix sur demande »
-- ---------------------------------------------------------------------
create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  category    text not null check (category in ('homme', 'femme', 'bazin-wax', 'enfants', 'accessoires')),
  price       integer check (price is null or price >= 0),
  badge       text check (badge is null or badge in ('nouveau', 'promo')),
  description text not null default '' check (char_length(description) <= 2000),
  images      text[] not null default '{}',
  visible     boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists products_listing_idx on public.products (visible, sort_order, created_at desc);

create or replace function public.touch_updated_at()
returns trigger language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 3. Réglages du site (une seule ligne, id = 1)
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  id            integer primary key default 1 check (id = 1),
  whatsapp      text not null default '221784200511',
  announcement  text not null default 'Livraison à Dakar en 24h · Régions en 3 à 4 jours',
  hero_eyebrow  text not null default 'Nouvelle collection · Dakar',
  hero_title    text not null default 'L''élégance qui s''accroche à vous',
  hero_text     text not null default 'Boubous brodés, bazin riche et costumes africains, coupés à Dakar pour ceux qui portent le style comme une signature.',
  hero_image    text,
  email         text not null default 'tdiop5590@gmail.com',
  instagram     text not null default '',
  tiktok        text not null default '',
  updated_at    timestamptz not null default now()
);

insert into public.settings (id) values (1) on conflict (id) do nothing;

drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 4. Sécurité (Row Level Security)
--    Visiteurs : lecture des produits visibles et des réglages.
--    Admins    : lecture et écriture de tout.
-- ---------------------------------------------------------------------
alter table public.admins   enable row level security;
alter table public.products enable row level security;
alter table public.settings enable row level security;

drop policy if exists "admins: lecture par soi-même" on public.admins;
create policy "admins: lecture par soi-même" on public.admins
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "produits: lecture publique" on public.products;
create policy "produits: lecture publique" on public.products
  for select to anon, authenticated using (visible or (select private.is_admin()));

drop policy if exists "produits: ajout admin" on public.products;
create policy "produits: ajout admin" on public.products
  for insert to authenticated with check ((select private.is_admin()));

drop policy if exists "produits: modification admin" on public.products;
create policy "produits: modification admin" on public.products
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists "produits: suppression admin" on public.products;
create policy "produits: suppression admin" on public.products
  for delete to authenticated using ((select private.is_admin()));

drop policy if exists "réglages: lecture publique" on public.settings;
create policy "réglages: lecture publique" on public.settings
  for select to anon, authenticated using (true);

drop policy if exists "réglages: écriture admin" on public.settings;
create policy "réglages: écriture admin" on public.settings
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------
-- 5. Stockage des photos : bucket public « produits »
--    Tout le monde peut voir les photos, seuls les admins peuvent en ajouter.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produits', 'produits', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "photos: ajout admin" on storage.objects;
create policy "photos: ajout admin" on storage.objects
  for insert to authenticated with check (bucket_id = 'produits' and (select private.is_admin()));

drop policy if exists "photos: modification admin" on storage.objects;
create policy "photos: modification admin" on storage.objects
  for update to authenticated using (bucket_id = 'produits' and (select private.is_admin()));

drop policy if exists "photos: suppression admin" on storage.objects;
create policy "photos: suppression admin" on storage.objects
  for delete to authenticated using (bucket_id = 'produits' and (select private.is_admin()));

-- ---------------------------------------------------------------------
-- 6. Après avoir créé le compte du client (Authentication › Users › Add user),
--    remplacez l'e-mail ci-dessous puis exécutez cette ligne :
--
--    insert into public.admins (user_id)
--    select id from auth.users where email = 'email-du-client@exemple.com';
-- ---------------------------------------------------------------------
