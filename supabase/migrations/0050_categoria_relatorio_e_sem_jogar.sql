-- ============================================================
-- 0050: duas consultas para a categoria do membro.
--   * financeiro_por_categoria: quanto entrou e quanto falta receber, por
--     categoria, separando mensalidade de jogo. O banco soma; a tela só
--     mostra (assim não esbarra no teto de 1.000 linhas da API).
--   * membros_sem_jogar: membros fixos que não confirmam presença há mais
--     de N dias (nem para jogo futuro) — candidatos a Inativo. Só sugere; quem decide é o admin.
-- As duas rodam com a permissão de quem chama (security invoker): a RLS de
-- pagamentos e presença continua valendo.
-- ============================================================

create or replace function public.financeiro_por_categoria(p_group uuid, p_mes date default null)
returns table (
  categoria text,
  mensalidade_recebido numeric,
  jogo_recebido numeric,
  recebido_no_mes numeric,
  a_receber numeric,
  pessoas bigint
)
language sql
stable
security invoker
set search_path to 'public'
as $$
  with base as (
    select
      coalesce(m.categoria, 'jogador') as categoria,
      p.member_id,
      p.amount,
      p.status,
      coalesce(p.paid_at::date, p.reference_month) as quando,
      case when p.tournament_id is null then 'mensalidade' else 'jogo' end as origem
    from payments p
    join group_members m on m.id = p.member_id
    where p.group_id = p_group
      and coalesce(p.kind, '') <> 'churrasco'
  )
  select
    c.categoria,
    coalesce(sum(b.amount) filter (where b.status = 'paid' and b.origem = 'mensalidade'), 0),
    coalesce(sum(b.amount) filter (where b.status = 'paid' and b.origem = 'jogo'), 0),
    coalesce(sum(b.amount) filter (
      where b.status = 'paid'
        and date_trunc('month', b.quando) = date_trunc('month', coalesce(p_mes, current_date))
    ), 0),
    coalesce(sum(b.amount) filter (where b.status in ('pending', 'overdue')), 0),
    (select count(*) from group_members gm
      where gm.group_id = p_group and gm.categoria = c.categoria)
  from (values ('jogador', 1), ('mensalista', 2), ('avulso', 3), ('convidado', 4), ('inativo', 5))
       as c(categoria, ordem)
  left join base b on b.categoria = c.categoria
  group by c.categoria, c.ordem
  order by c.ordem;
$$;

create or replace function public.membros_sem_jogar(p_group uuid, p_dias int default 60)
returns table (
  member_id uuid,
  nome text,
  categoria text,
  ultima_presenca date,
  dias_sem_jogar int
)
language sql
stable
security invoker
set search_path to 'public'
as $$
  select
    m.id,
    m.name,
    m.categoria,
    u.ultima,
    (current_date - coalesce(u.ultima, m.joined_at::date))::int
  from group_members m
  left join lateral (
    select max(t.date) as ultima
    from attendance a
    join tournaments t on t.id = a.tournament_id
    where a.member_id = m.id
      and a.status = 'yes'
      -- Jogo futuro também conta: quem já confirmou o próximo não parou.
  ) u on true
  where m.group_id = p_group
    and m.status = 'active'
    and not m.is_guest
    and m.categoria <> 'inativo'
    and m.role <> 'owner'
    and m.joined_at < now() - make_interval(days => p_dias)
    and coalesce(u.ultima, '1900-01-01') < current_date - p_dias
  order by u.ultima nulls first, m.name;
$$;

revoke all on function public.financeiro_por_categoria(uuid, date) from public, anon;
revoke all on function public.membros_sem_jogar(uuid, int) from public, anon;
grant execute on function public.financeiro_por_categoria(uuid, date) to authenticated;
grant execute on function public.membros_sem_jogar(uuid, int) to authenticated;
