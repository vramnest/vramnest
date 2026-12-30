-- Fill ticker and buy in the launch row by themselves when ca is saved.
-- ticker: read from the token contract on Robinhood Chain (symbol()), as $SYMBOL; buy: the token's Pons page.
-- A column you typed yourself is kept. Run once: SQL Editor -> New query -> paste -> Run.

create extension if not exists http with schema extensions;

create or replace function public.launch_autofill() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  res extensions.http_response;
  hex text;
  len int;
  sym text;
begin
  new.ca := trim(new.ca);
  if new.ca = '' then
    -- CA emptied: clear what was filled with it, keep anything typed at the same time
    if tg_op = 'UPDATE' and old.ca <> '' then
      if new.ticker = old.ticker then new.ticker := ''; end if;
      if new.buy = old.buy then new.buy := ''; end if;
    end if;
    return new;
  end if;
  -- a new CA replaces what was filled for the old one
  if tg_op = 'UPDATE' and new.ca is distinct from old.ca then
    if new.ticker = old.ticker then new.ticker := ''; end if;
    if new.buy = old.buy then new.buy := ''; end if;
  end if;
  if coalesce(new.buy, '') = '' then
    new.buy := 'https://www.ponsfamily.com/launchpad/' || new.ca;
  end if;
  if coalesce(new.ticker, '') = '' then
    begin
      perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '8');
      res := extensions.http_post(
        'https://rpc.mainnet.chain.robinhood.com',
        json_build_object('jsonrpc', '2.0', 'id', 1, 'method', 'eth_call',
          'params', json_build_array(json_build_object('to', new.ca, 'data', '0x95d89b41'), 'latest'))::text,
        'application/json');
      hex := substr(coalesce(res.content::json ->> 'result', ''), 3);
      if length(hex) >= 192 then
        len := ('x' || right(substr(hex, 65, 64), 16))::bit(64)::bigint;
        sym := trim(convert_from(decode(substr(hex, 129, len * 2), 'hex'), 'UTF8'));
        if sym <> '' then new.ticker := '$' || ltrim(sym, '$'); end if;
      end if;
    exception when others then
      raise notice 'ticker lookup failed: %', sqlerrm;  -- the CA is still saved; the bot and site read the ticker themselves
    end;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists launch_autofill on public.launch;
create trigger launch_autofill before insert or update on public.launch
  for each row execute function public.launch_autofill();
