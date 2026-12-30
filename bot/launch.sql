-- Vramnest launch details, read by the Telegram bot and by vramnest.fun (/ and /token).
-- Supabase project "vramnest" -> SQL Editor -> New query -> paste one block -> Run.

-- 1) AT LAUNCH: fill the contract address. Only this is required.
--    The ticker is then read from the token contract by itself; the buy link is optional.
update public.launch
set ca = '0xPASTE_THE_CONTRACT_ADDRESS_HERE',
    updated_at = now()
where id = 1
returning *;

-- 1b) Optional, same time or later: set the ticker and/or buy link yourself (used exactly as typed).
-- update public.launch set ticker = '$VRAM', buy = 'https://...', updated_at = now() where id = 1 returning *;

-- 2) See what is in it now.
-- select * from public.launch;

-- 3) Undo: empty everything again.
-- update public.launch set ticker = '', ca = '', buy = '', updated_at = now() where id = 1 returning *;


-- Already done once on 2026-12-30, kept for reference (do NOT run again):
-- create table public.launch (
--   id int primary key default 1 check (id = 1),
--   ticker text not null default '', ca text not null default '', buy text not null default '',
--   updated_at timestamptz not null default now());
-- alter table public.launch enable row level security;
-- create policy "anyone can read the launch row" on public.launch for select to anon, authenticated using (true);
-- revoke insert, update, delete, truncate on public.launch from anon, authenticated;
-- grant select on public.launch to anon, authenticated;
-- insert into public.launch (id) values (1);
