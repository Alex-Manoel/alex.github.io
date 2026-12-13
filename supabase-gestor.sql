-- ===========================================================================
-- Fila de Mensagens — migração de cargos e Painel do Gestor
-- ===========================================================================
-- COMO USAR
-- 1. No Supabase, abra SQL Editor > New query.
-- 2. Cole TODO este arquivo e clique em Run.
-- 3. Só depois suba os arquivos novos do app no GitHub Pages.
--
-- O que esta migração faz:
-- - adiciona profiles.role ('admin', 'gestor', 'vendedor' ou 'crediario')
--   e profiles.email;
-- - torna ADMIN MÁXIMO a conta mais antiga já existente. No projeto do Alex,
--   essa é a primeira conta criada (a dele). Se uma versão anterior tiver
--   deixado outros admins, eles são rebaixados para 'gestor' nesta migração;
--   contas novas nascem 'vendedor'. Ninguém vira outro admin pelo app;
-- - admin acessa e edita tudo, inclusive modelos/ajustes de qualquer perfil;
-- - gestor vê estatísticas, distribui/transfere clientes e resolve
--   duplicados, mas não muda cargos nem entra/edita perfil alheio;
-- - vendedor e crediário enxergam somente a própria base;
-- - impede auto-promoção e gestor alterando cargos;
-- - impede novos telefones duplicados entre contas diferentes;
-- - NÃO apaga duplicados antigos. Se eles existirem, continuam no banco para
--   o gestor resolver na aba Gestor; apenas novas duplicações são bloqueadas.
--
-- Este arquivo é idempotente: pode ser executado novamente sem recriar as
-- tabelas e sem apagar clientes, modelos, envios ou configurações.
-- ===========================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1) Papel e e-mail no perfil
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists role text not null default 'vendedor';

alter table public.profiles
  add column if not exists email text;

-- A versão anterior só aceitava admin/vendedor. Remove a restrição antiga
-- antes de normalizar/rebaixar, para funcionar com ou sem ela já aplicada.
alter table public.profiles
  drop constraint if exists profiles_role_check;

-- Normaliza qualquer valor inesperado antes de criar a nova restrição.
update public.profiles
set role = 'vendedor'
where role is null or role not in ('admin', 'gestor', 'vendedor', 'crediario');

-- Garante um perfil para qualquer conta Auth antiga que, por algum motivo,
-- ainda não tenha linha em profiles. Não altera perfis existentes.
insert into public.profiles (id, username, email, seller_name, role)
select
  u.id,
  split_part(coalesce(u.email, ''), '@', 1),
  u.email,
  initcap(split_part(split_part(coalesce(u.email, ''), '@', 1), '.', 1)),
  'vendedor'
from auth.users u
on conflict (id) do nothing;

-- Preenche o e-mail dos perfis existentes a partir do Supabase Auth.
update public.profiles p
set email = u.email
from auth.users u
where u.id = p.id
  and (p.email is null or p.email = '');

-- A conta Auth mais antiga vira o único ADMIN máximo. No uso previsto, é a
-- conta do Alex, criada antes das contas dos colaboradores.
update public.profiles p
set role = 'admin'
where p.id = (
  select u.id
  from auth.users u
  join public.profiles existing_profile on existing_profile.id = u.id
  order by u.created_at asc, u.id asc
  limit 1
);

-- Se a migração anterior (ou um ajuste manual) tiver deixado outros admins,
-- eles viram gestor. Assim existe um só ADM máximo e ninguém fica sem acesso
-- ao painel. Trocar o ADM máximo só é possível manualmente neste SQL.
update public.profiles p
set role = 'gestor'
where p.role = 'admin'
  and p.id <> (
    select u.id
    from auth.users u
    join public.profiles existing_profile on existing_profile.id = u.id
    order by u.created_at asc, u.id asc
    limit 1
  );

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'gestor', 'vendedor', 'crediario'));

create index if not exists profiles_role_idx
  on public.profiles (role, created_at);
create index if not exists clients_phone_idx
  on public.clients (phone);

-- ---------------------------------------------------------------------------
-- 2) Funções auxiliares e proteções
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER evita recursão das políticas RLS ao consultar profiles.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function public.is_gestor_ou_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role in ('admin', 'gestor')
  );
$$;

revoke all on function public.is_gestor_ou_admin() from public, anon;
grant execute on function public.is_gestor_ou_admin() to authenticated;

-- Regras de cargo pelo app/API:
-- - ninguém altera id/e-mail de perfil;
-- - somente o ADM máximo muda cargo, e somente para gestor/vendedor/crediario;
-- - o ADM máximo não pode ser rebaixado, nem por ele mesmo pelo app;
-- - gestor/vendedor/crediário editam apenas os próprios nome/loja/meta.
-- O SQL Editor/service role (auth.uid() nulo) continua podendo fazer
-- manutenção manual, inclusive trocar quem é o ADM máximo.
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    if new.id is distinct from old.id
       or new.email is distinct from old.email then
      raise exception 'Não é possível alterar id ou e-mail do perfil pelo app.'
        using errcode = '42501';
    end if;

    if new.role is distinct from old.role then
      if not public.is_admin() then
        raise exception 'Somente o ADM pode alterar cargos.'
          using errcode = '42501';
      end if;
      if old.role = 'admin' then
        raise exception 'O ADM máximo não pode ser rebaixado pelo app.'
          using errcode = '42501';
      end if;
      if new.role not in ('gestor', 'vendedor', 'crediario') then
        raise exception 'Pelo app, o cargo só pode ser Gestor, Vendedor ou Crediário.'
          using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role
  before update on public.profiles
  for each row execute function public.guard_profile_role();

-- O perfil do ADM máximo não pode ser apagado pelo app/API.
create or replace function public.guard_admin_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and old.role = 'admin' then
    raise exception 'O perfil do ADM máximo não pode ser excluído pelo app.'
      using errcode = '42501';
  end if;
  return old;
end;
$$;

drop trigger if exists profiles_guard_admin_delete on public.profiles;
create trigger profiles_guard_admin_delete
  before delete on public.profiles
  for each row execute function public.guard_admin_profile_delete();

-- Novos cadastros sempre nascem como vendedor e já guardam o e-mail.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, username, email, seller_name, role)
  values (
    new.id,
    split_part(coalesce(new.email, ''), '@', 1),
    new.email,
    initcap(split_part(split_part(coalesce(new.email, ''), '@', 1), '.', 1)),
    'vendedor'
  )
  on conflict (id) do update
    set email = excluded.email
    where public.profiles.email is null or public.profiles.email = '';
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Bloqueia telefone novo repetido em qualquer conta. Duplicados antigos não
-- são apagados e continuam podendo mudar de status; só não podem ser criados
-- de novo nem ter o telefone trocado para outro número já existente.
-- A trava por telefone evita corrida entre duas importações simultâneas.
create or replace function public.guard_global_phone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.phone is distinct from old.phone then
    perform pg_advisory_xact_lock(hashtextextended(new.phone, 0));

    if exists (
      select 1
      from public.clients c
      where c.phone = new.phone
        and c.id <> new.id
    ) then
      raise exception 'Telefone já cadastrado na loja.'
        using errcode = '23505';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists clients_guard_global_phone on public.clients;
create trigger clients_guard_global_phone
  before insert or update of phone on public.clients
  for each row execute function public.guard_global_phone();

-- Se hoje não houver duplicados, cria também o índice único global. Se já
-- houver, não falha e não apaga nada: o trigger acima bloqueia novos casos e
-- a aba Gestor lista os antigos para resolução manual.
do $$
begin
  if not exists (
    select phone
    from public.clients
    group by phone
    having count(*) > 1
  ) then
    create unique index if not exists clients_phone_global_unique_idx
      on public.clients (phone);
  else
    raise notice 'Existem telefones duplicados antigos. Nenhum dado foi apagado; resolva-os na aba Gestor. Novos duplicados já estão bloqueados.';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 3) RLS: ADM tudo; gestor painel/clientes; vendedor/crediário só o próprio
-- ---------------------------------------------------------------------------
alter table public.profiles  enable row level security;
alter table public.clients   enable row level security;
alter table public.templates enable row level security;
alter table public.sends     enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete
  on public.profiles, public.clients, public.templates, public.sends
  to authenticated;
revoke all
  on public.profiles, public.clients, public.templates, public.sends
  from anon;

-- Remove políticas antigas/novas com estes nomes antes de recriá-las.
drop policy if exists "profiles: dono lê e edita o próprio" on public.profiles;
drop policy if exists "profiles: leitura própria ou gestor" on public.profiles;
drop policy if exists "profiles: criação própria como vendedor" on public.profiles;
drop policy if exists "profiles: edição própria ou gestor" on public.profiles;
drop policy if exists "profiles: exclusão própria ou gestor" on public.profiles;

-- Gestor precisa ler os perfis para estatísticas/distribuição. Isso não lhe
-- dá acesso a modelos/ajustes alheios: edição de outro perfil é só do ADM.
create policy "profiles: leitura própria ou gestor"
  on public.profiles
  for select
  to authenticated
  using (id = auth.uid() or public.is_gestor_ou_admin());

create policy "profiles: criação própria como vendedor"
  on public.profiles
  for insert
  to authenticated
  with check (id = auth.uid() and role = 'vendedor');

create policy "profiles: edição própria ou gestor"
  on public.profiles
  for update
  to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

create policy "profiles: exclusão própria ou gestor"
  on public.profiles
  for delete
  to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "clients: dono gerencia os próprios" on public.clients;
drop policy if exists "clients: leitura própria ou gestor" on public.clients;
drop policy if exists "clients: criação própria ou gestor" on public.clients;
drop policy if exists "clients: edição própria ou gestor" on public.clients;
drop policy if exists "clients: exclusão própria ou gestor" on public.clients;

create policy "clients: leitura própria ou gestor"
  on public.clients
  for select
  to authenticated
  using (owner_id = auth.uid() or public.is_gestor_ou_admin());

create policy "clients: criação própria ou gestor"
  on public.clients
  for insert
  to authenticated
  with check (owner_id = auth.uid() or public.is_gestor_ou_admin());

-- O WITH CHECK impede vendedor/crediário de transferir um cliente para outra
-- conta por conta própria: o novo owner continua precisando ser ele mesmo.
-- Gestor e ADM podem transferir/resolver duplicados pelo painel.
create policy "clients: edição própria ou gestor"
  on public.clients
  for update
  to authenticated
  using (owner_id = auth.uid() or public.is_gestor_ou_admin())
  with check (owner_id = auth.uid() or public.is_gestor_ou_admin());

create policy "clients: exclusão própria ou gestor"
  on public.clients
  for delete
  to authenticated
  using (owner_id = auth.uid() or public.is_gestor_ou_admin());

-- Modelos são privados de cada pessoa e do ADM máximo (para ele entrar no
-- perfil e operar tudo). Gestor NÃO lê nem edita modelos alheios.
drop policy if exists "templates: dono gerencia os próprios" on public.templates;
drop policy if exists "templates: dono ou ADM gerencia" on public.templates;
create policy "templates: dono ou ADM gerencia"
  on public.templates
  for all
  to authenticated
  using (owner_id = auth.uid() or public.is_admin())
  with check (owner_id = auth.uid() or public.is_admin());

drop policy if exists "sends: dono gerencia os próprios" on public.sends;
drop policy if exists "sends: leitura própria ou gestor" on public.sends;
drop policy if exists "sends: criação própria ou gestor" on public.sends;
drop policy if exists "sends: edição própria ou gestor" on public.sends;
drop policy if exists "sends: exclusão própria ou gestor" on public.sends;

create policy "sends: leitura própria ou gestor"
  on public.sends
  for select
  to authenticated
  using (owner_id = auth.uid() or public.is_gestor_ou_admin());

create policy "sends: criação própria ou gestor"
  on public.sends
  for insert
  to authenticated
  with check (
    (owner_id = auth.uid() or public.is_gestor_ou_admin())
    and exists (
      select 1
      from public.clients c
      where c.id = client_id
        and c.owner_id = owner_id
    )
  );

create policy "sends: edição própria ou gestor"
  on public.sends
  for update
  to authenticated
  using (owner_id = auth.uid() or public.is_gestor_ou_admin())
  with check (owner_id = auth.uid() or public.is_gestor_ou_admin());

create policy "sends: exclusão própria ou gestor"
  on public.sends
  for delete
  to authenticated
  using (owner_id = auth.uid() or public.is_gestor_ou_admin());

-- ---------------------------------------------------------------------------
-- 4) RPC: verificar telefones já existentes sem revelar a base alheia
-- ---------------------------------------------------------------------------
-- Retorna somente os telefones informados que já existem e se são do próprio
-- usuário. Não retorna nome, dono nem qualquer outro dado do cliente.
create or replace function public.existing_phones(p_phones text[])
returns table (phone text, mine boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'É preciso estar logado.' using errcode = '42501';
  end if;

  if p_phones is null or coalesce(array_length(p_phones, 1), 0) = 0 then
    return;
  end if;

  if array_length(p_phones, 1) > 10000 then
    raise exception 'Confira no máximo 10000 telefones por vez.'
      using errcode = '22023';
  end if;

  return query
  select
    requested.phone,
    bool_or(c.owner_id = auth.uid()) as mine
  from (
    select distinct unnest(p_phones) as phone
  ) requested
  join public.clients c on c.phone = requested.phone
  group by requested.phone;
end;
$$;

revoke all on function public.existing_phones(text[]) from public, anon;
grant execute on function public.existing_phones(text[]) to authenticated;

-- Variante para o ADM importar backup dentro de outro perfil: "mine" passa a
-- ser relativo ao dono efetivo. Só o ADM pode consultar em nome de outro;
-- gestor/vendedor/crediário só consultam a própria base.
create or replace function public.existing_phones_for_owner(
  p_phones text[],
  p_owner_id uuid
)
returns table (phone text, mine boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'É preciso estar logado.' using errcode = '42501';
  end if;
  if p_owner_id is null or (p_owner_id <> auth.uid() and not public.is_admin()) then
    raise exception 'Somente o ADM pode verificar telefones de outro perfil.'
      using errcode = '42501';
  end if;
  if p_phones is null or coalesce(array_length(p_phones, 1), 0) = 0 then
    return;
  end if;
  if array_length(p_phones, 1) > 10000 then
    raise exception 'Confira no máximo 10000 telefones por vez.'
      using errcode = '22023';
  end if;

  return query
  select
    requested.phone,
    bool_or(c.owner_id = p_owner_id) as mine
  from (
    select distinct unnest(p_phones) as phone
  ) requested
  join public.clients c on c.phone = requested.phone
  group by requested.phone;
end;
$$;

revoke all on function public.existing_phones_for_owner(text[], uuid)
  from public, anon;
grant execute on function public.existing_phones_for_owner(text[], uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 5) RPC: importar/distribuir pulando telefones já existentes na loja
-- ---------------------------------------------------------------------------
-- - Vendedor/crediário só pode importar para si mesmo.
-- - Gestor e ADM podem distribuir em rodízio entre as pessoas selecionadas.
-- - Telefones inválidos, repetidos na lista ou já existentes são pulados e
--   contados; um duplicado não derruba a importação inteira.
create or replace function public.import_clients_distributed(
  p_rows jsonb,
  p_owner_ids uuid[],
  p_already_contacted boolean default false,
  p_contacted_month text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_can_distribute boolean;
  v_row jsonb;
  v_ordinal bigint;
  v_phone text;
  v_owner uuid;
  v_next_owner integer := 0;
  v_seen text[] := array[]::text[];
  v_counts jsonb := '{}'::jsonb;
  v_inserted integer := 0;
  v_skipped_existing integer := 0;
  v_skipped_duplicate_list integer := 0;
  v_skipped_invalid integer := 0;
  v_month text;
begin
  if v_uid is null then
    raise exception 'É preciso estar logado.' using errcode = '42501';
  end if;

  v_can_distribute := public.is_gestor_ou_admin();

  if p_owner_ids is null or coalesce(array_length(p_owner_ids, 1), 0) = 0 then
    raise exception 'Selecione pelo menos uma pessoa.' using errcode = '22023';
  end if;

  if not v_can_distribute and (
    array_length(p_owner_ids, 1) <> 1 or p_owner_ids[1] <> v_uid
  ) then
    raise exception 'Você só pode importar para a própria base.'
      using errcode = '42501';
  end if;

  if exists (
    select 1
    from unnest(p_owner_ids) as wanted(owner_id)
    left join public.profiles p on p.id = wanted.owner_id
    where p.id is null
  ) then
    raise exception 'Uma das pessoas selecionadas não existe.'
      using errcode = '22023';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'A lista de clientes é inválida.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_rows) > 10000 then
    raise exception 'Importe no máximo 10000 clientes por vez.'
      using errcode = '22023';
  end if;

  v_month := nullif(trim(coalesce(p_contacted_month, '')), '');
  if p_already_contacted then
    if v_month is null or v_month !~ '^\d{4}-\d{2}$' then
      v_month := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
    end if;
  else
    v_month := null;
  end if;

  for v_row, v_ordinal in
    select value, ordinality
    from jsonb_array_elements(p_rows) with ordinality
  loop
    v_phone := regexp_replace(coalesce(v_row ->> 'phone', ''), '\D', '', 'g');

    -- Aceita DDD + celular e completa o código do Brasil quando necessário.
    if length(v_phone) in (10, 11) then
      v_phone := '55' || v_phone;
    end if;

    if v_phone !~ '^55[1-9][0-9]9[0-9]{8}$' then
      v_skipped_invalid := v_skipped_invalid + 1;
      continue;
    end if;

    if v_phone = any(v_seen) then
      v_skipped_duplicate_list := v_skipped_duplicate_list + 1;
      continue;
    end if;
    v_seen := array_append(v_seen, v_phone);

    perform pg_advisory_xact_lock(hashtextextended(v_phone, 0));

    if exists (select 1 from public.clients c where c.phone = v_phone) then
      v_skipped_existing := v_skipped_existing + 1;
      continue;
    end if;

    v_owner := p_owner_ids[1 + (v_next_owner % array_length(p_owner_ids, 1))];
    v_next_owner := v_next_owner + 1;

    insert into public.clients (
      owner_id, name, phone, city, product, note, tag,
      status, attempts, queued_at, status_at, contacted_month
    ) values (
      v_owner,
      coalesce(v_row ->> 'name', ''),
      v_phone,
      coalesce(v_row ->> 'city', ''),
      coalesce(v_row ->> 'product', ''),
      coalesce(v_row ->> 'note', ''),
      coalesce(v_row ->> 'tag', ''),
      case when p_already_contacted then 'enviado' else 'pendente' end,
      case when p_already_contacted then 1 else 0 end,
      now() + (v_ordinal * interval '1 millisecond'),
      now(),
      v_month
    );

    v_inserted := v_inserted + 1;
    v_counts := jsonb_set(
      v_counts,
      array[v_owner::text],
      to_jsonb(coalesce((v_counts ->> v_owner::text)::integer, 0) + 1),
      true
    );
  end loop;

  return jsonb_build_object(
    'inserted', v_inserted,
    'skipped_existing', v_skipped_existing,
    'skipped_duplicate_list', v_skipped_duplicate_list,
    'skipped_invalid', v_skipped_invalid,
    'per_owner', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'owner_id', wanted.owner_id,
          'inserted', coalesce((v_counts ->> wanted.owner_id::text)::integer, 0)
        )
        order by wanted.position
      )
      from unnest(p_owner_ids) with ordinality as wanted(owner_id, position)
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.import_clients_distributed(jsonb, uuid[], boolean, text)
  from public, anon;
grant execute on function public.import_clients_distributed(jsonb, uuid[], boolean, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 6) RPCs: transferir cliente (gestor/ADM) e mudar cargo (só ADM)
-- ---------------------------------------------------------------------------
-- Move também o histórico de envios para o novo dono, para os contadores do
-- painel acompanharem a base atual. O modelo usado no envio antigo é limpo,
-- pois pertencia ao vendedor anterior.
create or replace function public.transfer_client(
  p_client_id uuid,
  p_new_owner_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client public.clients%rowtype;
begin
  if auth.uid() is null or not public.is_gestor_ou_admin() then
    raise exception 'Somente Gestor ou ADM pode transferir clientes.'
      using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles where id = p_new_owner_id) then
    raise exception 'Pessoa de destino não existe.' using errcode = '22023';
  end if;

  select * into v_client
  from public.clients
  where id = p_client_id
  for update;

  if not found then
    raise exception 'Cliente não encontrado.' using errcode = '22023';
  end if;

  if v_client.owner_id = p_new_owner_id then
    return to_jsonb(v_client);
  end if;

  update public.sends
  set owner_id = p_new_owner_id,
      template_id = null
  where client_id = p_client_id;

  update public.clients
  set owner_id = p_new_owner_id,
      queued_at = case when status = 'pendente' then now() else queued_at end
  where id = p_client_id
  returning * into v_client;

  return to_jsonb(v_client);
end;
$$;

revoke all on function public.transfer_client(uuid, uuid) from public, anon;
grant execute on function public.transfer_client(uuid, uuid) to authenticated;

-- Mudar cargo pelo app: somente o ADM máximo, nunca para admin e nunca no
-- próprio ADM. Gestor/vendedor/crediário não conseguem usar esta função.
create or replace function public.set_profile_role(
  p_profile_id uuid,
  p_role text
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Somente o ADM pode alterar cargos.'
      using errcode = '42501';
  end if;
  if p_role not in ('gestor', 'vendedor', 'crediario') then
    raise exception 'Pelo app, o cargo só pode ser Gestor, Vendedor ou Crediário.'
      using errcode = '22023';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_profile_id
  for update;

  if not found then
    raise exception 'Perfil não encontrado.' using errcode = '22023';
  end if;
  if v_profile.role = 'admin' or v_profile.id = auth.uid() then
    raise exception 'O ADM máximo não pode ser rebaixado pelo app.'
      using errcode = '42501';
  end if;

  update public.profiles
  set role = p_role
  where id = p_profile_id
  returning * into v_profile;

  return v_profile;
end;
$$;

revoke all on function public.set_profile_role(uuid, text) from public, anon;
grant execute on function public.set_profile_role(uuid, text) to authenticated;

-- Conferência rápida (aparece no resultado do SQL Editor):
select
  p.email,
  p.seller_name,
  p.role,
  p.created_at
from public.profiles p
order by p.created_at asc;
