-- 0056 — Financeiro: somas feitas pelo banco, "vencida" calculada na leitura,
-- revisão do que ficou sem classificação e categorias de quadra unificadas.
--
-- Regra do dono do grupo: o que foi pago e lançado em entradas e saídas fica
-- preservado. Nada aqui muda valor, data, status ou quem pagou. Só:
--   * o rótulo da categoria "Quadra" passa a "Aluguel da quadra" (mesma coisa);
--   * cobranças sem tipo e despesas sem categoria recebem a classificação que
--     o administrador escolher, uma a uma, pela tela (financeiro_classificar).
--
-- "Vencida" não é gravada: é a cobrança pendente com vencimento já passado.
-- Gravar o status mexeria no gatilho de cobrança do jogo, que procura
-- cobranças 'pending'.

-- ---------- 1) resumo (o banco soma; a tela só mostra) ----------
-- Mês de uma entrada: data do pagamento no horário de Brasília (ou o mês de
-- referência, se não houver data). Saída: data da despesa.
create or replace function public.financeiro_resumo(p_group uuid, p_mes date default null)
returns json
language sql
stable
security invoker   -- a RLS de payments/expenses/revenues vale
set search_path = public
as $$
  with mes as (
    select date_trunc('month', coalesce(p_mes, (now() at time zone 'America/Sao_Paulo')::date))::date as ini
  ),
  hoje as (select (now() at time zone 'America/Sao_Paulo')::date as d),
  ent as (
    select p.amount as v,
           date_trunc('month', coalesce((p.paid_at at time zone 'America/Sao_Paulo')::date, p.reference_month))::date as m,
           'cobranca' as origem
    from payments p where p.group_id = p_group and p.status = 'paid'
    union all
    select r.amount, date_trunc('month', r.revenue_date)::date, 'receita'
    from revenues r where r.group_id = p_group
  ),
  sai as (
    select e.amount as v, date_trunc('month', e.expense_date)::date as m
    from expenses e where e.group_id = p_group
  ),
  abertas as (
    select p.amount, (p.due_date is not null and p.due_date < (select d from hoje)) as vencida
    from payments p
    where p.group_id = p_group and p.status in ('pending', 'overdue')
  )
  select json_build_object(
    'recebido_cobrancas', coalesce((select sum(v) from ent where origem = 'cobranca'), 0),
    'receitas',           coalesce((select sum(v) from ent where origem = 'receita'), 0),
    'despesas',           coalesce((select sum(v) from sai), 0),
    'saldo',              coalesce((select sum(v) from ent), 0) - coalesce((select sum(v) from sai), 0),
    'pendentes_qtd',      (select count(*) from abertas where not vencida),
    'pendentes_valor',    coalesce((select sum(amount) from abertas where not vencida), 0),
    'vencidas_qtd',       (select count(*) from abertas where vencida),
    'vencidas_valor',     coalesce((select sum(amount) from abertas where vencida), 0),
    'mes',                (select ini from mes),
    'saldo_inicial',      coalesce((select sum(v) from ent where m < (select ini from mes)), 0)
                          - coalesce((select sum(v) from sai where m < (select ini from mes)), 0),
    'entradas_mes',       coalesce((select sum(v) from ent where m = (select ini from mes)), 0),
    'saidas_mes',         coalesce((select sum(v) from sai where m = (select ini from mes)), 0)
  )
$$;
revoke execute on function public.financeiro_resumo(uuid, date) from public, anon;
grant execute on function public.financeiro_resumo(uuid, date) to authenticated;

-- ---------- 2) categorias de quadra: um nome só ----------
update public.expenses set category = 'Aluguel da quadra' where category = 'Quadra';
delete from public.finance_categories where kind = 'despesa' and name = 'Quadra';

-- ---------- 3) o que ficou sem classificação ----------
-- Cobrança sem tipo, com a sugestão do tipo; despesa sem categoria.
create or replace function public.financeiro_sem_classificacao(p_group uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.is_group_admin(p_group) then
    json_build_object('cobrancas', '[]'::json, 'despesas', '[]'::json)
  else json_build_object(
    'cobrancas', coalesce((
      select json_agg(json_build_object(
        'id', p.id, 'nome', gm.name, 'categoria', gm.categoria, 'valor', p.amount,
        'mes', p.reference_month, 'pago_em', p.paid_at, 'status', p.status,
        'jogo', t.name, 'jogo_data', t.date,
        'sugestao', case
          when p.tournament_id is not null and gm.categoria = 'avulso' then 'avulso'
          when p.tournament_id is not null then 'convidado'
          when gm.categoria = 'convidado' then 'convidado'
          else 'mensalidade' end
      ) order by p.reference_month desc, gm.name)
      from payments p
      left join group_members gm on gm.id = p.member_id
      left join tournaments t on t.id = p.tournament_id
      where p.group_id = p_group and p.kind is null), '[]'::json),
    'despesas', coalesce((
      select json_agg(json_build_object(
        'id', e.id, 'descricao', e.description, 'valor', e.amount, 'data', e.expense_date
      ) order by e.expense_date desc)
      from expenses e
      where e.group_id = p_group and coalesce(trim(e.category), '') = ''), '[]'::json)
  ) end
$$;
revoke execute on function public.financeiro_sem_classificacao(uuid) from public, anon;
grant execute on function public.financeiro_sem_classificacao(uuid) to authenticated;

-- Grava só o tipo da cobrança e a categoria da despesa, e só onde estava em
-- branco. Valor, data, status e pessoa nunca mudam por aqui.
create or replace function public.financeiro_classificar(
  p_group uuid,
  p_cobrancas json default '[]',
  p_despesas json default '[]'
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  n_cob int := 0;
  n_desp int := 0;
begin
  if not public.is_group_admin(p_group) then
    return json_build_object('error', 'Só o administrador do grupo pode classificar lançamentos.');
  end if;

  update payments p
     set kind = x.tipo
    from json_to_recordset(coalesce(p_cobrancas, '[]')) as x(id uuid, tipo text)
   where p.id = x.id
     and p.group_id = p_group
     and p.kind is null
     and x.tipo in ('mensalidade', 'convidado', 'avulso', 'churrasco');
  get diagnostics n_cob = row_count;

  update expenses e
     set category = left(trim(x.categoria), 40)
    from json_to_recordset(coalesce(p_despesas, '[]')) as x(id uuid, categoria text)
   where e.id = x.id
     and e.group_id = p_group
     and coalesce(trim(e.category), '') = ''
     and coalesce(trim(x.categoria), '') <> '';
  get diagnostics n_desp = row_count;

  return json_build_object('ok', true, 'cobrancas', n_cob, 'despesas', n_desp);
end;
$$;
revoke execute on function public.financeiro_classificar(uuid, json, json) from public, anon;
grant execute on function public.financeiro_classificar(uuid, json, json) to authenticated;
