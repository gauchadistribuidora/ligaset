-- ============================================================
-- 0052: membros repetidos — fechar a torneira e juntar os que já existem.
-- ============================================================
-- A 0048 fez o "convidar amigo" reaproveitar quem já existe, mas outros
-- caminhos continuaram criando uma pessoa nova a cada convite: "convidar como
-- minha dupla", "entrar pelo convite", "convidado do churrasco" e o login de
-- convidado. Resultado no Cartel (14/12/2026): 26 nomes repetidos, cerca de
-- 40 cadastros a mais (Luan 6x, Rafael 5x, Fernando Villar 3x...).
--
-- 1) nome_chave / membro_pelo_nome: comparam o nome sem acento, sem
--    maiúscula e sem espaço sobrando. "Luís  Goulart" = "luis goulart".
-- 2) Todo caminho que cria convidado pergunta antes a membro_pelo_nome.
-- 3) membros_repetidos: a lista para a tela, com a sugestão de quem fica.
-- 4) juntar_membros: passa presença, pagamento, dupla, pneu, campeão, voto e
--    convite para o cadastro que fica, e só então apaga os outros.

-- ---------- 1) comparação de nome ----------
create or replace function public.nome_chave(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(regexp_replace(btrim(translate(coalesce(p, ''),
    'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
    'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), '\s+', ' ', 'g'))
$$;

-- Quem fica, quando há mais de um com o mesmo nome: ativo, fixo, mais antigo.
create or replace function public.membro_pelo_nome(p_group uuid, p_nome text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select gm.id
  from public.group_members gm
  where gm.group_id = p_group
    and public.nome_chave(gm.name) = public.nome_chave(p_nome)
    and public.nome_chave(p_nome) <> ''
  order by (gm.user_id is not null) desc,
           (gm.status = 'active') desc,
           (not gm.is_guest) desc,
           gm.joined_at, gm.id
  limit 1
$$;
revoke execute on function public.membro_pelo_nome(uuid, text) from public, anon, authenticated;

-- Convidado que volta: se o cadastro achado estava inativo, volta como
-- convidado (paga o jogo). Fixo ativo continua como está.
create or replace function public.reaproveitar_como_convidado(p_id uuid, p_host uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.group_members
     set status = 'active',
         categoria = 'convidado',
         is_guest = true,
         invited_by = coalesce(p_host, invited_by)
   where id = p_id and status <> 'active';

  update public.group_members
     set invited_by = coalesce(p_host, invited_by)
   where id = p_id and is_guest and status = 'active';
end;
$$;
revoke execute on function public.reaproveitar_como_convidado(uuid, uuid) from public, anon, authenticated;

-- ---------- 2) caminhos de entrada ----------

-- 2a) Convidar alguém como minha dupla (página de confirmação do jogo).
create or replace function public.public_add_guest_partner(p_code text, p_member uuid, p_nome text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  nome text;
  novo uuid;
  atual uuid;
  parceiro_dele uuid;
  valor numeric;
  quando date;
  reaproveitado boolean := false;
begin
  select tt.id, tt.group_id, tt.confirmations_open, tt.date as data,
         gs.guest_fee
    into t
  from public.tournaments tt
  left join public.group_settings gs on gs.group_id = tt.group_id
  where tt.confirm_code is not null and tt.confirm_code = p_code;

  if t.id is null then
    return json_build_object('error', 'Link inválido.');
  end if;
  if not t.confirmations_open then
    return json_build_object('error', 'A lista deste jogo está fechada.');
  end if;

  if not exists (
    select 1 from public.group_members gm
    where gm.id = p_member and gm.group_id = t.group_id and gm.status = 'active'
  ) then
    return json_build_object('error', 'Atleta não é deste grupo.');
  end if;

  nome := nullif(btrim(coalesce(p_nome, '')), '');
  if nome is null or length(nome) < 2 then
    return json_build_object('error', 'Escreva o nome do convidado.');
  end if;
  if length(nome) > 60 then
    return json_build_object('error', 'Nome muito longo.');
  end if;

  -- Quem já tem dupla precisa desfazer antes — evita convidado órfão.
  select a.partner_member_id into atual
  from public.attendance a
  where a.tournament_id = t.id and a.member_id = p_member;

  if atual is not null then
    return json_build_object('error', 'Desfaça sua dupla atual antes de convidar alguém.');
  end if;

  -- Já existe alguém com esse nome no grupo? É a mesma pessoa.
  novo := public.membro_pelo_nome(t.group_id, nome);

  if novo = p_member then
    return json_build_object('error', 'Escreva o nome da sua dupla, não o seu.');
  end if;

  if novo is not null then
    select a.partner_member_id into parceiro_dele
    from public.attendance a
    where a.tournament_id = t.id and a.member_id = novo;

    if parceiro_dele is not null and parceiro_dele <> p_member then
      return json_build_object(
        'error',
        (select gm.name from public.group_members gm where gm.id = novo)
          || ' já está na lista com outra dupla neste jogo.'
      );
    end if;

    reaproveitado := true;
    perform public.reaproveitar_como_convidado(novo, p_member);
    select gm.name into nome from public.group_members gm where gm.id = novo;
  else
    insert into public.group_members (group_id, name, role, status, is_guest, invited_by)
    values (t.group_id, nome, 'player', 'active', true, p_member)
    returning id into novo;
  end if;

  insert into public.attendance (group_id, tournament_id, member_id, status, partner_member_id, updated_at)
  values (t.group_id, t.id, p_member, 'yes', novo, now())
  on conflict (tournament_id, member_id)
  do update set status = 'yes', partner_member_id = novo, updated_at = now();

  insert into public.attendance (group_id, tournament_id, member_id, status, partner_member_id, updated_at)
  values (t.group_id, t.id, novo, 'yes', p_member, now())
  on conflict (tournament_id, member_id)
  do update set status = 'yes', partner_member_id = p_member, updated_at = now();

  -- Cobrança da quadra: só convidado/avulso, uma por jogo (a do gatilho de
  -- categoria conta).
  valor := coalesce(t.guest_fee, 0);
  quando := coalesce(t.data, current_date);
  if valor > 0
     and exists (
       select 1 from public.group_members gm
       where gm.id = novo and gm.categoria in ('convidado', 'avulso')
     )
     and not exists (
       select 1 from public.payments p
       where p.member_id = novo and p.tournament_id = t.id
         and coalesce(p.kind, '') <> 'churrasco'
     )
  then
    insert into public.payments (group_id, member_id, amount, reference_month, due_date, status, tournament_id, kind)
    values (t.group_id, novo, valor, date_trunc('month', quando)::date, quando, 'pending', t.id, 'convidado');
  end if;

  return json_build_object('ok', true, 'id', novo, 'nome', nome, 'reaproveitado', reaproveitado);
end;
$$;

-- 2b) Convidar amigo (já reaproveitava só convidado ativo; agora qualquer um).
create or replace function public.public_add_guest(p_code text, p_nome text, p_host uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  nome text;
  novo uuid;
  anfitriao uuid;
  valor numeric;
  quando date;
  reaproveitado boolean := false;
begin
  select tt.id, tt.group_id, tt.confirmations_open, tt.date as data,
         gs.guest_fee
    into t
  from public.tournaments tt
  left join public.group_settings gs on gs.group_id = tt.group_id
  where tt.confirm_code is not null and tt.confirm_code = p_code;

  if t.id is null then
    return json_build_object('error', 'Link inválido.');
  end if;
  if not t.confirmations_open then
    return json_build_object('error', 'A lista deste jogo está fechada.');
  end if;

  nome := nullif(btrim(coalesce(p_nome, '')), '');
  if nome is null or length(nome) < 2 then
    return json_build_object('error', 'Escreva o nome do convidado.');
  end if;
  if length(nome) > 60 then
    return json_build_object('error', 'Nome muito longo.');
  end if;

  if p_host is null or not exists (
    select 1 from public.group_members gm
    where gm.id = p_host and gm.group_id = t.group_id and gm.status = 'active'
  ) then
    return json_build_object('error', 'Diga quem está trazendo o convidado.');
  end if;
  anfitriao := p_host;

  novo := public.membro_pelo_nome(t.group_id, nome);

  if novo is not null then
    reaproveitado := true;
    perform public.reaproveitar_como_convidado(novo, anfitriao);
    select gm.name into nome from public.group_members gm where gm.id = novo;
  else
    insert into public.group_members (group_id, name, role, status, is_guest, invited_by)
    values (t.group_id, nome, 'player', 'active', true, anfitriao)
    returning id into novo;
  end if;

  insert into public.attendance (group_id, tournament_id, member_id, status, updated_at)
  values (t.group_id, t.id, novo, 'yes', now())
  on conflict (tournament_id, member_id)
  do update set status = 'yes', updated_at = now();

  valor := coalesce(t.guest_fee, 0);
  quando := coalesce(t.data, current_date);
  if valor > 0
     and exists (
       select 1 from public.group_members gm
       where gm.id = novo and gm.categoria in ('convidado', 'avulso')
     )
     and not exists (
       select 1 from public.payments p
       where p.member_id = novo and p.tournament_id = t.id
         and coalesce(p.kind, '') <> 'churrasco'
     )
  then
    insert into public.payments (group_id, member_id, amount, reference_month, due_date, status, tournament_id, kind)
    values (t.group_id, novo, valor, date_trunc('month', quando)::date, quando, 'pending', t.id, 'convidado');
  end if;

  return json_build_object('ok', true, 'nome', nome, 'reaproveitado', reaproveitado);
end;
$$;

-- 2c) Entrar pelo link de convite, sem login.
create or replace function public.public_join_invite(p_code text, p_nome text, p_host uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  inv record;
  nome text;
  novo uuid;
  anfitriao uuid;
  valor numeric;
  quando date;
begin
  select gi.group_id, gi.tournament_id, gi.invited_by,
         gs.guest_fee, t.date as data, t.confirmations_open
    into inv
  from public.guest_invites gi
  left join public.group_settings gs on gs.group_id = gi.group_id
  left join public.tournaments t on t.id = gi.tournament_id
  where gi.code = p_code;

  if inv.group_id is null then
    return json_build_object('error', 'Convite inválido ou expirado.');
  end if;
  if inv.tournament_id is not null and not coalesce(inv.confirmations_open, false) then
    return json_build_object('error', 'A lista deste jogo está fechada.');
  end if;

  nome := nullif(btrim(coalesce(p_nome, '')), '');
  if nome is null or length(nome) < 2 then
    return json_build_object('error', 'Escreva o seu nome.');
  end if;
  if length(nome) > 60 then
    return json_build_object('error', 'Nome muito longo.');
  end if;

  if p_host is not null and exists (
    select 1 from public.group_members gm
    where gm.id = p_host and gm.group_id = inv.group_id
  ) then
    anfitriao := p_host;
  else
    anfitriao := inv.invited_by;
  end if;

  novo := public.membro_pelo_nome(inv.group_id, nome);
  if novo is not null then
    perform public.reaproveitar_como_convidado(novo, anfitriao);
    select gm.name into nome from public.group_members gm where gm.id = novo;
  else
    insert into public.group_members (group_id, name, role, status, is_guest, invited_by)
    values (inv.group_id, nome, 'player', 'active', true, anfitriao)
    returning id into novo;
  end if;

  if inv.tournament_id is not null then
    insert into public.attendance (group_id, tournament_id, member_id, status, updated_at)
    values (inv.group_id, inv.tournament_id, novo, 'yes', now())
    on conflict (tournament_id, member_id)
    do update set status = 'yes', updated_at = now();
  end if;

  valor := coalesce(inv.guest_fee, 0);
  quando := coalesce(inv.data, current_date);
  if valor > 0 and inv.tournament_id is not null
     and exists (
       select 1 from public.group_members gm
       where gm.id = novo and gm.categoria in ('convidado', 'avulso')
     )
     and not exists (
       select 1 from public.payments p
       where p.member_id = novo and p.tournament_id = inv.tournament_id
         and coalesce(p.kind, '') <> 'churrasco'
     )
  then
    insert into public.payments (group_id, member_id, amount, reference_month, due_date, status, tournament_id, kind)
    values (inv.group_id, novo, valor, date_trunc('month', quando)::date, quando, 'pending', inv.tournament_id, 'convidado');
  end if;

  return json_build_object('ok', true, 'nome', nome);
end;
$$;

-- 2d) Convidado do churrasco.
create or replace function public.public_add_churrasco_guest(p_code text, p_nome text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  nome text;
  novo uuid;
begin
  select tt.id, tt.group_id, tt.confirmations_open, tt.has_churrasco into t
  from public.tournaments tt
  where tt.confirm_code is not null and tt.confirm_code = p_code;

  if t.id is null then
    return json_build_object('error', 'Link inválido.');
  end if;
  if not t.confirmations_open then
    return json_build_object('error', 'A lista deste jogo está fechada.');
  end if;
  if not t.has_churrasco then
    return json_build_object('error', 'Este jogo não tem churrasco.');
  end if;

  nome := nullif(btrim(coalesce(p_nome, '')), '');
  if nome is null or length(nome) < 2 then
    return json_build_object('error', 'Escreva o nome do convidado.');
  end if;
  if length(nome) > 60 then
    return json_build_object('error', 'Nome muito longo.');
  end if;

  novo := public.membro_pelo_nome(t.group_id, nome);
  if novo is not null then
    perform public.reaproveitar_como_convidado(novo, null);
    select gm.name into nome from public.group_members gm where gm.id = novo;
  else
    insert into public.group_members (group_id, name, role, status, is_guest)
    values (t.group_id, nome, 'player', 'active', true)
    returning id into novo;
  end if;

  -- Sem resposta no jogo: veio só para a carne. Se já estava na lista, só
  -- marca o churrasco.
  insert into public.attendance (group_id, tournament_id, member_id, churrasco, updated_at)
  values (t.group_id, t.id, novo, true, now())
  on conflict (tournament_id, member_id)
  do update set churrasco = true, updated_at = now();

  return json_build_object('ok', true, 'id', novo, 'nome', nome);
end;
$$;

-- 2e) Convidado com login: se já existe um cadastro com o nome dele, sem
-- conta ligada, liga a conta a esse cadastro em vez de criar outro.
create or replace function public.join_as_guest(p_code text, p_host uuid default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  inv record;
  uid uuid := auth.uid();
  ja  record;
  prof record;
  mid uuid;
  nome text;
  anfitriao uuid;
  valor numeric;
  quando date;
begin
  if uid is null then
    return json_build_object('error', 'Faça login para confirmar.');
  end if;

  select gi.group_id, gi.tournament_id, gi.invited_by,
         gs.guest_fee, t.date as data
    into inv
  from public.guest_invites gi
  left join public.group_settings gs on gs.group_id = gi.group_id
  left join public.tournaments t on t.id = gi.tournament_id
  where gi.code = p_code;

  if inv.group_id is null then
    return json_build_object('error', 'Convite inválido ou expirado.');
  end if;

  if p_host is not null and exists (
    select 1 from public.group_members gm
    where gm.id = p_host and gm.group_id = inv.group_id
  ) then
    anfitriao := p_host;
  else
    anfitriao := inv.invited_by;
  end if;

  select id, is_guest into ja
  from public.group_members
  where group_id = inv.group_id and user_id = uid;

  if ja.id is not null then
    mid := ja.id;
    if ja.is_guest and anfitriao is not null then
      update public.group_members set invited_by = anfitriao where id = mid;
    end if;
  else
    select full_name, email into prof from public.profiles where id = uid;
    nome := coalesce(nullif(trim(prof.full_name), ''), split_part(coalesce(prof.email,'convidado'), '@', 1));

    select gm.id into mid
    from public.group_members gm
    where gm.group_id = inv.group_id
      and gm.user_id is null
      and public.nome_chave(gm.name) = public.nome_chave(nome)
    order by (gm.status = 'active') desc, (not gm.is_guest) desc, gm.joined_at, gm.id
    limit 1;

    if mid is not null then
      update public.group_members
         set user_id = uid,
             email = coalesce(email, prof.email)
       where id = mid;
      perform public.reaproveitar_como_convidado(mid, anfitriao);
    else
      insert into public.group_members (group_id, user_id, name, email, role, status, is_guest, invited_by)
      values (inv.group_id, uid, nome, prof.email, 'player', 'active', true, anfitriao)
      returning id into mid;
    end if;
  end if;

  if inv.tournament_id is not null then
    insert into public.attendance (group_id, tournament_id, member_id, status, updated_at)
    values (inv.group_id, inv.tournament_id, mid, 'yes', now())
    on conflict (tournament_id, member_id)
    do update set status = 'yes', updated_at = now();
  end if;

  valor := coalesce(inv.guest_fee, 0);
  quando := coalesce(inv.data, current_date);
  if valor > 0
     and inv.tournament_id is not null
     and exists (
       select 1 from public.group_members gm
       where gm.id = mid and gm.categoria in ('convidado', 'avulso')
     )
     and not exists (
       select 1 from public.payments p
       where p.member_id = mid and p.tournament_id = inv.tournament_id
         and coalesce(p.kind, '') <> 'churrasco'
     )
  then
    insert into public.payments (group_id, member_id, amount, reference_month, due_date, status, tournament_id, kind)
    values (inv.group_id, mid, valor, date_trunc('month', quando)::date, quando, 'pending', inv.tournament_id, 'convidado');
  end if;

  return json_build_object('ok', true, 'group_id', inv.group_id);
end;
$$;

-- ---------- 3) lista dos repetidos ----------
-- Só para o administrador do grupo. "obvio" = nome com sobrenome e no máximo
-- uma conta do app entre eles; só o primeiro nome ("Luan") pede conferência.
create or replace function public.membros_repetidos(p_group uuid)
returns table (chave text, nome text, obvio boolean, membros json)
language sql
stable
security definer
set search_path = public
as $$
  with m as (
    select gm.*, public.nome_chave(gm.name) as k,
      (select count(*) from public.attendance a where a.member_id = gm.id) as presencas,
      (select count(*) from public.payments p where p.member_id = gm.id) as pagamentos
    from public.group_members gm
    where gm.group_id = p_group
      and public.is_group_admin(p_group)
      and public.nome_chave(gm.name) <> ''
  ),
  ordenado as (
    select m.*,
      row_number() over (
        partition by m.k
        order by (m.user_id is not null) desc,
                 (m.status = 'active') desc,
                 (not m.is_guest) desc,
                 m.presencas desc,
                 m.joined_at, m.id
      ) as pos
    from m
  )
  select o.k,
         min(o.name) filter (where o.pos = 1),
         position(' ' in o.k) > 0 and count(distinct o.user_id) <= 1,
         json_agg(json_build_object(
           'id', o.id, 'name', o.name, 'categoria', o.categoria,
           'status', o.status, 'phone', o.phone, 'email', o.email,
           'no_app', o.user_id is not null, 'joined_at', o.joined_at,
           'presencas', o.presencas, 'pagamentos', o.pagamentos,
           'sugerido', o.pos = 1
         ) order by o.pos)
  from ordenado o
  group by o.k
  having count(*) > 1
  order by o.k
$$;
revoke execute on function public.membros_repetidos(uuid) from public, anon;
grant execute on function public.membros_repetidos(uuid) to authenticated;

-- ---------- 4) juntar ----------
create or replace function public.juntar_membros(p_group uuid, p_manter uuid, p_juntar uuid[])
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  d uuid;
  dup record;
  pg record;
  conflito record;
  contas int;
  juntados int := 0;
  pagamentos int := 0;
begin
  if not public.is_group_admin(p_group) then
    return json_build_object('error', 'Só o administrador do grupo pode juntar cadastros.');
  end if;

  p_juntar := array(select distinct x from unnest(p_juntar) x where x is not null and x <> p_manter);
  if coalesce(array_length(p_juntar, 1), 0) = 0 then
    return json_build_object('error', 'Escolha ao menos um cadastro para juntar.');
  end if;

  if not exists (select 1 from public.group_members where id = p_manter and group_id = p_group)
     or (select count(*) from public.group_members where id = any(p_juntar) and group_id = p_group)
        <> array_length(p_juntar, 1) then
    return json_build_object('error', 'Algum cadastro não é deste grupo. Atualize a página e tente de novo.');
  end if;

  if exists (select 1 from public.group_members where id = any(p_juntar) and role = 'owner') then
    return json_build_object('error', 'O dono do grupo não pode ser juntado a outro cadastro. Escolha ele como o que fica.');
  end if;

  select count(distinct user_id) into contas
  from public.group_members
  where id = any(p_juntar || p_manter) and user_id is not null;
  if contas > 1 then
    return json_build_object('error', 'Dois desses cadastros têm conta própria no app. São pessoas diferentes ou contas duplicadas: não dá para juntar por aqui.');
  end if;

  foreach d in array p_juntar loop
    select * into dup from public.group_members where id = d;

    -- Pagamentos primeiro: assim a presença que mudar de dono não gera
    -- cobrança nova (o gatilho vê a que já foi transferida).
    for pg in select * from public.payments where member_id = d loop
      select * into conflito from public.payments p
      where p.member_id = p_manter
        and (
          (pg.tournament_id is not null and p.tournament_id = pg.tournament_id
             and coalesce(p.kind, '') = coalesce(pg.kind, ''))
          or (pg.tournament_id is null and p.tournament_id is null
             and p.reference_month = pg.reference_month)
        )
      limit 1;

      if conflito.id is null then
        update public.payments set member_id = p_manter where id = pg.id;
      elsif pg.status = 'pending' and pg.receipt_url is null and pg.paid_at is null then
        delete from public.payments where id = pg.id;         -- a cópia em aberto some
      elsif conflito.status = 'pending' and conflito.receipt_url is null and conflito.paid_at is null then
        delete from public.payments where id = conflito.id;   -- fica a que foi paga
        update public.payments set member_id = p_manter where id = pg.id;
      elsif pg.tournament_id is not null then
        update public.payments set member_id = p_manter where id = pg.id; -- os dois pagos: dinheiro real, ficam os dois
      else
        raise exception 'MENSALIDADE_DUPLA %', to_char(pg.reference_month, 'MM/YYYY');
      end if;
      pagamentos := pagamentos + 1;
    end loop;

    -- Presença: no mesmo jogo, fica uma só. Nunca se muda o status de uma
    -- linha aqui: o gatilho de cobrança (update of status) criaria uma
    -- cobrança nova de jogo antigo. Em vez disso, fica a linha que já diz "sim".
    -- (a) só o repetido disse sim: a linha dele fica, a de quem fica sai.
    update public.attendance a
       set churrasco = coalesce(a.churrasco, false) or coalesce(k.churrasco, false),
           partner_member_id = coalesce(a.partner_member_id, k.partner_member_id)
      from public.attendance k
     where a.member_id = d and k.member_id = p_manter and k.tournament_id = a.tournament_id
       and a.status = 'yes' and k.status is distinct from 'yes';
    delete from public.attendance k
     using public.attendance a
     where a.member_id = d and k.member_id = p_manter and k.tournament_id = a.tournament_id
       and a.status = 'yes' and k.status is distinct from 'yes';
    -- (b) nos demais, fica a linha de quem fica (só soma churrasco e dupla).
    update public.attendance k
       set churrasco = coalesce(k.churrasco, false) or coalesce(a.churrasco, false),
           partner_member_id = coalesce(k.partner_member_id, a.partner_member_id)
      from public.attendance a
     where a.member_id = d and k.member_id = p_manter and k.tournament_id = a.tournament_id;
    delete from public.attendance a
     where a.member_id = d
       and exists (select 1 from public.attendance k where k.member_id = p_manter and k.tournament_id = a.tournament_id);
    update public.attendance set member_id = p_manter where member_id = d;
    update public.attendance set partner_member_id = p_manter where partner_member_id = d;
    -- Quem ficaria como dupla de si mesmo perde a dupla.
    update public.attendance set partner_member_id = null where member_id = p_manter and partner_member_id = p_manter;

    delete from public.tournament_players tp
     where tp.member_id = d
       and exists (select 1 from public.tournament_players k where k.member_id = p_manter and k.tournament_id = tp.tournament_id);
    update public.tournament_players set member_id = p_manter where member_id = d;
    insert into public.tournament_players (tournament_id, member_id)
    select a.tournament_id, p_manter from public.attendance a
     where a.member_id = p_manter and a.status = 'yes'
    on conflict do nothing;

    update public.teams set player1_id = p_manter where player1_id = d;
    update public.teams set player2_id = p_manter where player2_id = d;

    delete from public.pneus x
     where x.member_id = d and x.match_id is not null
       and exists (select 1 from public.pneus k where k.member_id = p_manter and k.match_id = x.match_id);
    update public.pneus set member_id = p_manter where member_id = d;
    update public.pneu_seasons set member_id = p_manter where member_id = d;

    delete from public.poll_votes v
     where v.voter_id = d
       and exists (select 1 from public.poll_votes k where k.voter_id = p_manter and k.poll_id = v.poll_id);
    update public.poll_votes set voter_id = p_manter where voter_id = d;
    update public.poll_votes set choice_id = p_manter where choice_id = d;

    update public.champions set member1_id = p_manter where member1_id = d;
    update public.champions set member2_id = p_manter where member2_id = d;

    update public.guest_invites set invited_by = p_manter where invited_by = d;
    update public.group_members set invited_by = p_manter where invited_by = d;
    update public.group_members set invited_by = null where id = p_manter and invited_by = p_manter;
    update public.tournaments set churrasco_payee = p_manter where churrasco_payee = d;

    -- O que só o repetido tinha (telefone, e-mail, foto, conta) passa para
    -- quem fica. E-mail e conta são únicos no grupo: soltar antes.
    update public.group_members set email = null, user_id = null where id = d;
    update public.group_members k
       set phone = coalesce(k.phone, dup.phone),
           email = coalesce(k.email, dup.email),
           avatar_url = coalesce(k.avatar_url, dup.avatar_url),
           user_id = coalesce(k.user_id, dup.user_id)
     where k.id = p_manter;

    delete from public.group_members where id = d;
    juntados := juntados + 1;
  end loop;

  -- Juntou um fixo com um convidado: quem fica ativo continua ativo.
  if exists (select 1 from public.group_members where id = p_manter and status <> 'active')
     and (select count(*) from public.attendance a join public.tournaments t on t.id = a.tournament_id
          where a.member_id = p_manter and a.status = 'yes' and t.date >= current_date - 60) > 0 then
    update public.group_members set status = 'active', categoria = case when categoria = 'inativo' then 'convidado' else categoria end
     where id = p_manter;
  end if;

  return json_build_object('ok', true, 'juntados', juntados, 'pagamentos', pagamentos);
exception
  when raise_exception then
    if sqlerrm like 'MENSALIDADE_DUPLA%' then
      return json_build_object('error',
        'Os dois cadastros têm mensalidade PAGA do mesmo mês (' || split_part(sqlerrm, ' ', 2)
        || '). Confira no Financeiro antes de juntar: pode ter sido paga duas vezes.');
    end if;
    raise;
end;
$$;
revoke execute on function public.juntar_membros(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.juntar_membros(uuid, uuid, uuid[]) to authenticated;
