-- 0055 — Membros: nomes parecidos para juntar, último jogo de cada um e busca
-- de cadastros (inclusive inativos) ao convidar.
--
-- 1) membros_ultimo_jogo: quantas presenças e quando foi o último jogo, para a
--    lista de Membros mostrar em letras miúdas. Quem soma é o banco (a lista
--    de presenças passa fácil de mil linhas).
-- 2) membros_parecidos: pares de nomes escritos diferente que podem ser a
--    mesma pessoa ("Lucas de Lima" × "Lucas Lima", "Erick" × "Erik",
--    "Rafa Cardoso" × "Rafael Cardoso"). Nunca sugere quem jogou o mesmo jogo
--    (eram duas pessoas na quadra) nem o par que o admin disse ser diferente.
-- 3) membros_nao_repetidos + membros_marcar_diferentes: "não é a mesma pessoa".
-- 4) public_buscar_cadastros: ao digitar o nome do convidado na página do
--    jogo, lista quem já tem cadastro no grupo, inativos inclusive.

-- ---------- 1) último jogo ----------
create or replace function public.membros_ultimo_jogo(p_group uuid)
returns table (member_id uuid, presencas int, ultimo_jogo date, proximo_jogo date)
language sql
stable
security invoker   -- a RLS de attendance vale: cada um lê o que já lia
set search_path = public
as $$
  select a.member_id,
         count(*)::int,
         max(t.date) filter (where t.date <= current_date),
         min(t.date) filter (where t.date > current_date)
  from attendance a
  join tournaments t on t.id = a.tournament_id
  where a.group_id = p_group
    and a.status = 'yes'
  group by a.member_id
$$;
revoke execute on function public.membros_ultimo_jogo(uuid) from public, anon;
grant execute on function public.membros_ultimo_jogo(uuid) to authenticated;

-- ---------- 3) pares marcados como pessoas diferentes ----------
create table if not exists public.membros_nao_repetidos (
  group_id uuid not null references public.groups(id) on delete cascade,
  a uuid not null references public.group_members(id) on delete cascade,
  b uuid not null references public.group_members(id) on delete cascade,
  feito_por uuid default auth.uid(),
  feito_em timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
alter table public.membros_nao_repetidos enable row level security;
revoke all on table public.membros_nao_repetidos from anon;
drop policy if exists nao_repetidos_admin_le on public.membros_nao_repetidos;
create policy nao_repetidos_admin_le on public.membros_nao_repetidos
  for select to authenticated using (public.is_group_admin(group_id));

create or replace function public.membros_marcar_diferentes(p_group uuid, p_a uuid, p_b uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_group_admin(p_group) then
    return json_build_object('error', 'Só o administrador do grupo pode fazer isso.');
  end if;
  if (select count(*) from group_members where id in (p_a, p_b) and group_id = p_group) <> 2 then
    return json_build_object('error', 'Algum cadastro não é deste grupo. Atualize a página.');
  end if;
  insert into membros_nao_repetidos (group_id, a, b)
  values (p_group, least(p_a, p_b), greatest(p_a, p_b))
  on conflict do nothing;
  return json_build_object('ok', true);
end;
$$;
revoke execute on function public.membros_marcar_diferentes(uuid, uuid, uuid) from public, anon;
grant execute on function public.membros_marcar_diferentes(uuid, uuid, uuid) to authenticated;

-- ---------- 2) nomes parecidos ----------
-- Chave sem "de/da/do/dos/das/e": "Lucas de Lima" = "Lucas Lima".
create or replace function public.nome_chave_curta(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select trim(regexp_replace(
    regexp_replace(' ' || public.nome_chave(p) || ' ', ' (de|da|do|dos|das|e|di|del) ', ' ', 'g'),
    ' (de|da|do|dos|das|e|di|del) ', ' ', 'g'))
$$;

-- Cada palavra igual ou uma começando a outra (mín. 3 letras): "rafa cardoso"
-- × "rafael cardoso". Mesmo número de palavras.
create or replace function public.nomes_abreviados(a text, b text)
returns boolean
language sql
immutable
as $$
  select array_length(x, 1) = array_length(y, 1)
     and not exists (
       select 1
       from unnest(x, y) as p(u, v)
       where not (u = v
                  or (length(u) >= 3 and v like u || '%')
                  or (length(v) >= 3 and u like v || '%'))
     )
  from (select string_to_array(a, ' ') x, string_to_array(b, ' ') y) s
$$;

create or replace function public.membros_parecidos(p_group uuid)
returns table (chave text, nome text, obvio boolean, motivo text, membros json)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with m as (
    select gm.id, gm.name, gm.categoria, gm.status, gm.phone, gm.email,
           gm.user_id, gm.is_guest, gm.joined_at,
           public.nome_chave(gm.name) as k,
           public.nome_chave_curta(gm.name) as kc,
           (select count(*) from attendance a where a.member_id = gm.id) as presencas,
           (select count(*) from payments p where p.member_id = gm.id) as pagamentos,
           (select max(t.date) from attendance a join tournaments t on t.id = a.tournament_id
             where a.member_id = gm.id and a.status = 'yes' and t.date <= current_date) as ultimo_jogo
    from group_members gm
    where gm.group_id = p_group
      and gm.juntado_a is null
      and gm.role <> 'owner'
      and public.is_group_admin(p_group)
      and length(public.nome_chave(gm.name)) >= 3
  ),
  pares as (
    select x.*, y.id as y_id,
      case
        when x.kc = y.kc then 'mesmo nome sem "de/da"'
        when public.nomes_abreviados(x.kc, y.kc) then 'nome abreviado'
        when levenshtein(left(x.k, 60), left(y.k, 60))
             <= case when least(length(x.k), length(y.k)) >= 8 then 2 else 1 end
          then 'escrita parecida'
        when position(' ' in x.k) = 0 and y.k like x.k || ' %' then 'só o primeiro nome'
        when position(' ' in y.k) = 0 and x.k like y.k || ' %' then 'só o primeiro nome'
      end as motivo
    from m x
    join m y on x.id < y.id and x.k <> y.k
    where not (x.user_id is not null and y.user_id is not null)
      and not exists (select 1 from membros_nao_repetidos n where n.a = x.id and n.b = y.id)
      -- jogaram o mesmo jogo: eram duas pessoas na quadra
      and not exists (
        select 1 from attendance a1
        join attendance a2 on a2.tournament_id = a1.tournament_id and a2.member_id = y.id and a2.status = 'yes'
        where a1.member_id = x.id and a1.status = 'yes')
  ),
  achados as (select * from pares where motivo is not null),
  linhas as (
    select p.id || '-' || p.y_id as chave, p.motivo, mm.*,
      row_number() over (
        partition by p.id, p.y_id
        order by (mm.user_id is not null) desc, (mm.status = 'active') desc,
                 (not mm.is_guest) desc, mm.presencas desc, length(mm.name) desc,
                 mm.joined_at, mm.id) as pos
    from achados p
    join m mm on mm.id in (p.id, p.y_id)
  )
  select l.chave,
         min(l.name) filter (where l.pos = 1) || ' × ' || min(l.name) filter (where l.pos = 2),
         false,
         min(l.motivo),
         json_agg(json_build_object(
           'id', l.id, 'name', l.name, 'categoria', l.categoria, 'status', l.status,
           'phone', l.phone, 'email', l.email, 'no_app', l.user_id is not null,
           'joined_at', l.joined_at, 'presencas', l.presencas, 'pagamentos', l.pagamentos,
           'ultimo_jogo', l.ultimo_jogo, 'sugerido', l.pos = 1
         ) order by l.pos)
  from linhas l
  group by l.chave
  order by min(case l.motivo when 'só o primeiro nome' then 1 else 0 end),
           min(l.name) filter (where l.pos = 1)
$$;
revoke execute on function public.membros_parecidos(uuid) from public, anon;
grant execute on function public.membros_parecidos(uuid) to authenticated;

-- ---------- 4) busca de cadastros no convite ----------
create or replace function public.public_buscar_cadastros(p_code text, p_busca text)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  grupo uuid;
  k text := public.nome_chave(p_busca);
begin
  if length(k) < 2 then
    return '[]'::json;
  end if;

  select t.group_id into grupo
  from tournaments t
  where t.confirm_code is not null and t.confirm_code = p_code;
  if grupo is null then
    select gi.group_id into grupo from guest_invites gi where gi.code = p_code;
  end if;
  if grupo is null then
    return '[]'::json;
  end if;

  -- Só nome e situação: telefone e e-mail nunca saem por aqui.
  return coalesce((
    select json_agg(json_build_object('id', x.id, 'nome', x.name, 'situacao', x.situacao)
                    order by x.comeca desc, x.name)
    from (
      select gm.id, gm.name,
        case when gm.status <> 'active' or gm.categoria = 'inativo' then 'inativo'
             when gm.is_guest then 'convidado'
             else 'membro' end as situacao,
        (public.nome_chave(gm.name) like k || '%') as comeca
      from group_members gm
      where gm.group_id = grupo
        and gm.juntado_a is null
        and public.nome_chave(gm.name) like '%' || k || '%'
      order by 4 desc, gm.name
      limit 20
    ) x
  ), '[]'::json);
end;
$$;
revoke execute on function public.public_buscar_cadastros(text, text) from public;
grant execute on function public.public_buscar_cadastros(text, text) to anon, authenticated;
