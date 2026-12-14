-- ============================================================
-- 0054: nome parecido no convite, histórico das junções e nome padronizado.
-- ============================================================
-- Pedido do Henrique (14/12/2026), depois dos 26 nomes repetidos do Cartel:
--  - ao convidar "Fernando Vilar", perguntar "Você quis dizer Fernando Villar?";
--  - guardar quem juntou o quê e quando;
--  - "FERNANDO VILLAR" vira "Fernando Villar" sozinho.

-- Distância entre palavras ("vilar" x "villar" = 1). Extensão oficial do
-- Postgres, já disponível no Supabase.
create extension if not exists fuzzystrmatch with schema extensions;

-- ---------- 1) nome parecido ----------
-- O convite é público (link do jogo), então a função resolve o grupo pelo
-- código e devolve no máximo 3 nomes, só os parecidos com o que foi digitado.
-- "igual" = mesmo nome sem acento/maiúscula: esse o convite já reaproveita.
create or replace function public.nomes_parecidos(p_code text, p_nome text)
returns json
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  grupo uuid;
  k text := public.nome_chave(p_nome);
begin
  if length(k) < 3 then
    return '[]'::json;
  end if;

  select t.group_id into grupo
  from public.tournaments t
  where t.confirm_code is not null and t.confirm_code = p_code;
  if grupo is null then
    select gi.group_id into grupo from public.guest_invites gi where gi.code = p_code;
  end if;
  if grupo is null then
    return '[]'::json;
  end if;

  return coalesce((
    select json_agg(json_build_object('id', x.id, 'nome', x.name, 'igual', x.d = 0) order by x.d, x.name)
    from (
      select gm.id, gm.name,
        case
          when public.nome_chave(gm.name) = k then 0
          else levenshtein(left(public.nome_chave(gm.name), 60), left(k, 60))
        end as d,
        public.nome_chave(gm.name) as kk
      from public.group_members gm
      where gm.group_id = grupo
        and gm.juntado_a is null
        and public.nome_chave(gm.name) <> ''
    ) x
    where x.kk = k
       -- escrita parecida: até 1 letra de diferença em nome curto, 2 a partir de 5 letras
       -- ("Albnio" -> "Albino", "Vilar" -> "Villar")
       or (x.d <= case when length(k) >= 5 then 2 else 1 end)
       -- só o primeiro nome digitado ("Fernando" -> "Fernando Villar") ou o contrário
       or x.kk like k || ' %'
       or k like x.kk || ' %'
    limit 3
  ), '[]'::json);
end;
$$;
revoke execute on function public.nomes_parecidos(text, text) from public;
grant execute on function public.nomes_parecidos(text, text) to anon, authenticated;

-- ---------- 2) histórico das junções ----------
create table if not exists public.membros_juncoes (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  manter_id uuid references public.group_members (id) on delete set null,
  manter_nome text not null,
  juntados jsonb not null,           -- [{id, nome, categoria, presencas, pagamentos, arquivado}]
  feito_por uuid,                    -- auth.users.id de quem tocou em Juntar
  feito_por_nome text,
  feito_em timestamptz not null default now()
);
create index if not exists membros_juncoes_grupo on public.membros_juncoes (group_id, feito_em desc);

alter table public.membros_juncoes enable row level security;
revoke all on table public.membros_juncoes from anon;
drop policy if exists membros_juncoes_admin_le on public.membros_juncoes;
create policy membros_juncoes_admin_le on public.membros_juncoes
  for select to authenticated
  using (public.is_group_admin(group_id));
-- Sem política de escrita: só juntar_membros (security definer) grava.

-- juntar_membros passa a registrar. Mesmo corpo da 0053 + o histórico.
create or replace function public.juntar_membros(p_group uuid, p_manter uuid, p_juntar uuid[])
returns json language plpgsql security definer set search_path = public as $$
declare d uuid; dup record; contas int; juntados int := 0; arquivados int := 0;
  registro jsonb := '[]'::jsonb; arquivou boolean; quem text;
begin
  if not public.is_group_admin(p_group) then
    return json_build_object('error', 'Só o administrador do grupo pode juntar cadastros.');
  end if;
  p_juntar := array(select distinct x from unnest(p_juntar) x where x is not null and x <> p_manter);
  if coalesce(array_length(p_juntar, 1), 0) = 0 then
    return json_build_object('error', 'Escolha ao menos um cadastro para juntar.');
  end if;
  if not exists (select 1 from public.group_members where id = p_manter and group_id = p_group and juntado_a is null)
     or (select count(*) from public.group_members where id = any(p_juntar) and group_id = p_group and juntado_a is null) <> array_length(p_juntar, 1) then
    return json_build_object('error', 'Algum cadastro não é deste grupo ou já foi juntado. Atualize a página e tente de novo.');
  end if;
  if exists (select 1 from public.group_members where id = any(p_juntar) and role = 'owner') then
    return json_build_object('error', 'O dono do grupo não pode ser juntado a outro cadastro. Escolha ele como o que fica.');
  end if;
  select count(distinct user_id) into contas from public.group_members where id = any(p_juntar || p_manter) and user_id is not null;
  if contas > 1 then
    return json_build_object('error', 'Dois desses cadastros têm conta própria no app. São pessoas diferentes ou contas duplicadas: não dá para juntar por aqui.');
  end if;
  foreach d in array p_juntar loop
    select * into dup from public.group_members where id = d;
    -- Foto do repetido ANTES de mexer, para o histórico.
    registro := registro || jsonb_build_object(
      'id', d, 'nome', dup.name, 'categoria', dup.categoria, 'telefone', dup.phone,
      'desde', dup.joined_at,
      'presencas', (select count(*) from public.attendance a where a.member_id = d),
      'pagamentos', (select count(*) from public.payments p where p.member_id = d));
    -- Presença: nunca muda status (o gatilho de cobrança lançaria cobrança nova).
    update public.attendance a set churrasco = coalesce(a.churrasco, false) or coalesce(k.churrasco, false), partner_member_id = coalesce(a.partner_member_id, k.partner_member_id)
      from public.attendance k where a.member_id = d and k.member_id = p_manter and k.tournament_id = a.tournament_id and a.status = 'yes' and k.status is distinct from 'yes';
    delete from public.attendance k using public.attendance a
     where a.member_id = d and k.member_id = p_manter and k.tournament_id = a.tournament_id and a.status = 'yes' and k.status is distinct from 'yes';
    update public.attendance k set churrasco = coalesce(k.churrasco, false) or coalesce(a.churrasco, false), partner_member_id = coalesce(k.partner_member_id, a.partner_member_id)
      from public.attendance a where a.member_id = d and k.member_id = p_manter and k.tournament_id = a.tournament_id;
    delete from public.attendance a where a.member_id = d and exists (select 1 from public.attendance k where k.member_id = p_manter and k.tournament_id = a.tournament_id);
    update public.attendance set member_id = p_manter where member_id = d;
    update public.attendance set partner_member_id = p_manter where partner_member_id = d;
    update public.attendance set partner_member_id = null where member_id = p_manter and partner_member_id = p_manter;
    delete from public.tournament_players tp where tp.member_id = d and exists (select 1 from public.tournament_players k where k.member_id = p_manter and k.tournament_id = tp.tournament_id);
    update public.tournament_players set member_id = p_manter where member_id = d;
    insert into public.tournament_players (tournament_id, member_id) select a.tournament_id, p_manter from public.attendance a where a.member_id = p_manter and a.status = 'yes' on conflict do nothing;
    update public.teams set player1_id = p_manter where player1_id = d;
    update public.teams set player2_id = p_manter where player2_id = d;
    delete from public.pneus x where x.member_id = d and x.match_id is not null and exists (select 1 from public.pneus k where k.member_id = p_manter and k.match_id = x.match_id);
    update public.pneus set member_id = p_manter where member_id = d;
    update public.pneu_seasons set member_id = p_manter where member_id = d;
    delete from public.poll_votes v where v.voter_id = d and exists (select 1 from public.poll_votes k where k.voter_id = p_manter and k.poll_id = v.poll_id);
    update public.poll_votes set voter_id = p_manter where voter_id = d;
    update public.poll_votes set choice_id = p_manter where choice_id = d;
    update public.champions set member1_id = p_manter where member1_id = d;
    update public.champions set member2_id = p_manter where member2_id = d;
    update public.guest_invites set invited_by = p_manter where invited_by = d;
    update public.group_members set invited_by = p_manter where invited_by = d;
    update public.group_members set invited_by = null where id = p_manter and invited_by = p_manter;
    update public.group_members set juntado_a = p_manter where juntado_a = d;
    update public.group_members set email = null, user_id = null where id = d;
    update public.group_members k set phone = coalesce(k.phone, dup.phone), email = coalesce(k.email, dup.email), avatar_url = coalesce(k.avatar_url, dup.avatar_url), user_id = coalesce(k.user_id, dup.user_id) where k.id = p_manter;
    -- Com lançamento financeiro: arquiva, sem tocar no lançamento (0053).
    arquivou := exists (select 1 from public.payments p where p.member_id = d)
             or exists (select 1 from public.tournaments t where t.churrasco_payee = d);
    if arquivou then
      update public.group_members set juntado_a = p_manter, status = 'inactive', categoria = 'inativo' where id = d;
      arquivados := arquivados + 1;
    else
      delete from public.group_members where id = d;
    end if;
    registro := jsonb_set(registro, array[(jsonb_array_length(registro) - 1)::text, 'arquivado'], to_jsonb(arquivou));
    juntados := juntados + 1;
  end loop;
  if exists (select 1 from public.group_members where id = p_manter and status <> 'active')
     and (select count(*) from public.attendance a join public.tournaments t on t.id = a.tournament_id where a.member_id = p_manter and a.status = 'yes' and t.date >= current_date - 60) > 0 then
    update public.group_members set status = 'active', categoria = case when categoria = 'inativo' then 'convidado' else categoria end where id = p_manter;
  end if;

  select coalesce(
           (select gm.name from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid() limit 1),
           (select p.full_name from public.profiles p where p.id = auth.uid()),
           'Administrador')
    into quem;
  insert into public.membros_juncoes (group_id, manter_id, manter_nome, juntados, feito_por, feito_por_nome)
  values (p_group, p_manter, (select name from public.group_members where id = p_manter), registro, auth.uid(), quem);

  return json_build_object('ok', true, 'juntados', juntados, 'arquivados', arquivados);
end;
$$;
revoke execute on function public.juntar_membros(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.juntar_membros(uuid, uuid, uuid[]) to authenticated;

-- ---------- 3) nome padronizado ----------
-- Só mexe em nome TODO maiúsculo ou TODO minúsculo: quem escreveu
-- "McDonald" ou "D'Ávila" de propósito não é corrigido. Mesmas regras do
-- properName (lib/format.ts): conectores em minúscula no meio do nome.
create or replace function public.nome_proprio(p text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  -- "gabriel_bortolo" (veio do e-mail) vira "gabriel bortolo".
  s text := btrim(regexp_replace(replace(coalesce(p, ''), '_', ' '), '\s+', ' ', 'g'));
  c text;
  m text[];
begin
  if s = '' or not (s = upper(s) or s = lower(s)) or s !~ '[[:alpha:]]' then
    return s;
  end if;
  -- Sigla ou apelido curto ("JP", "ZP"): fica como a pessoa escreveu.
  if length(regexp_replace(s, '[^[:alpha:]]', '', 'g')) <= 3 then
    return s;
  end if;
  s := initcap(lower(s));
  foreach c in array array['de','da','das','do','dos','e','di','del','van','von','y'] loop
    -- duas passadas: "Maria Da E Silva" tem conectores vizinhos
    s := replace(s, ' ' || initcap(c) || ' ', ' ' || c || ' ');
    s := replace(s, ' ' || initcap(c) || ' ', ' ' || c || ' ');
  end loop;
  -- Depois de apóstrofo, maiúscula: "D'ávila" -> "D'Ávila".
  loop
    m := regexp_match(s, '''([[:lower:]])');
    exit when m is null;
    s := regexp_replace(s, '''' || m[1], '''' || upper(m[1]));
  end loop;
  return s;
end;
$$;

create or replace function public.tg_membro_nome_padrao()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.name is not null then
    new.name := public.nome_proprio(new.name);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_membro_nome_padrao on public.group_members;
create trigger trg_membro_nome_padrao
  before insert or update of name on public.group_members
  for each row execute function public.tg_membro_nome_padrao();

-- Os que já existem.
update public.group_members
   set name = public.nome_proprio(name)
 where name is distinct from public.nome_proprio(name);
