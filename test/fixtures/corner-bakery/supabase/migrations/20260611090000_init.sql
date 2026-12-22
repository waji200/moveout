create table public.orders (id uuid primary key default gen_random_uuid(), item text not null);
alter table public.orders enable row level security;
insert into storage.buckets (id, name, public) values ('cake-photos', 'cake-photos', true);
