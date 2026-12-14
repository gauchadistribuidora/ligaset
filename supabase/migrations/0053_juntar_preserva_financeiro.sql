-- ============================================================
-- 0053: juntar repetidos NÃO mexe no financeiro.
-- ============================================================
-- Regra do Henrique (14/12/2026): "Não alterar nada do que já foi pago, o que
-- foi lançado em entradas e saídas deve ficar preservado."
--
-- A 0052 passava os pagamentos para o cadastro que fica e apagava cobrança em
-- aberto repetida. Agora:
--   - payments: nenhuma linha é alterada ou apagada pela junção;
--   - tournaments.churrasco_payee (quem recebe o churrasco): não muda;
--   - expenses e month_closings nunca tiveram ligação com membro.
-- O cadastro repetido que tem pagamento (ou recebe churrasco) não é apagado:
-- fica arquivado, com juntado_a apontando para quem ficou. Some das listas de
-- membros, mas continua dono dos lançamentos dele, do jeito que foram feitos.
-- Sem nenhum lançamento, o repetido é apagado como antes.

alter table public.group_members
  add column if not exists juntado_a uuid references public.group_members (id) on delete set null;

comment on column public.group_members.juntado_a is
  'Cadastro repetido arquivado pela junção: aponta para o cadastro que ficou. Os pagamentos continuam neste registro, intactos.';

-- Arquivado não volta por convite nem aparece como repetido.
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
    and gm.juntado_a is null
    and public.nome_chave(gm.name) = public.nome_chave(p_nome)
    and public.nome_chave(p_nome) <> ''
  order by (gm.user_id is not null) desc,
           (gm.status = 'active') desc,
           (not gm.is_guest) desc,
           gm.joined_at, gm.id
  limit 1
$$;
revoke execute on function public.membro_pelo_nome(uuid, text) from public, anon, authenticated;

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
      and gm.juntado_a is null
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

create or replace function public.juntar_membros(p_group uuid, p_manter uuid, p_juntar uuid[])
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  d uuid;
  dup record;
  contas int;
  juntados int := 0;
  arquivados int := 0;
begin
  if not public.is_group_admin(p_group) then
    return json_build_object('error', 'Só o administrador do grupo pode juntar cadastros.');
  end if;

  p_juntar := array(select distinct x from unnest(p_juntar) x where x is not null and x <> p_manter);
  if coalesce(array_length(p_juntar, 1), 0) = 0 then
    return json_build_object('error', 'Escolha ao menos um cadastro para juntar.');
  end if;

  if not exists (select 1 from public.group_members where id = p_manter and group_id = p_group and juntado_a is null)
     or (select count(*) from public.group_members where id = any(p_juntar) and group_id = p_group and juntado_a is null)
        <> array_length(p_juntar, 1) then
    return json_build_object('error', 'Algum cadastro não é deste grupo ou já foi juntado. Atualize a página e tente de novo.');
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

    -- Presença: no mesmo jogo, fica uma só. Nunca se muda o status de uma
    -- linha: o gatilho de cobrança (update of status) lançaria cobrança nova.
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
    -- Arquivados antes nele passam a apontar para quem fica.
    update public.group_members set juntado_a = p_manter where juntado_a = d;

    -- Telefone, e-mail, foto e conta passam para quem fica. E-mail e conta
    -- são únicos no grupo: soltar antes.
    update public.group_members set email = null, user_id = null where id = d;
    update public.group_members k
       set phone = coalesce(k.phone, dup.phone),
           email = coalesce(k.email, dup.email),
           avatar_url = coalesce(k.avatar_url, dup.avatar_url),
           user_id = coalesce(k.user_id, dup.user_id)
     where k.id = p_manter;

    -- Com lançamento financeiro: arquiva, sem tocar no lançamento.
    if exists (select 1 from public.payments p where p.member_id = d)
       or exists (select 1 from public.tournaments t where t.churrasco_payee = d) then
      update public.group_members
         set juntado_a = p_manter, status = 'inactive', categoria = 'inativo'
       where id = d;
      arquivados := arquivados + 1;
    else
      delete from public.group_members where id = d;
    end if;
    juntados := juntados + 1;
  end loop;

  -- Juntou um inativo com um convidado que vem jogando: quem fica volta ativo.
  if exists (select 1 from public.group_members where id = p_manter and status <> 'active')
     and (select count(*) from public.attendance a join public.tournaments t on t.id = a.tournament_id
          where a.member_id = p_manter and a.status = 'yes' and t.date >= current_date - 60) > 0 then
    update public.group_members
       set status = 'active',
           categoria = case when categoria = 'inativo' then 'convidado' else categoria end
     where id = p_manter;
  end if;

  return json_build_object('ok', true, 'juntados', juntados, 'arquivados', arquivados);
end;
$$;
revoke execute on function public.juntar_membros(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.juntar_membros(uuid, uuid, uuid[]) to authenticated;

-- Login de convidado: não liga a conta a um cadastro arquivado.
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
      and gm.juntado_a is null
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
