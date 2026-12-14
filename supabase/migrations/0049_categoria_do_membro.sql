-- ============================================================
-- 0049: categoria do membro (quem paga o quê)
--
--   jogador     -> ainda não classificado. Continua como era antes:
--                  paga a mensalidade cheia e não paga por jogo.
--   mensalista  -> paga a mensalidade cheia, não paga por jogo.
--   avulso      -> paga a mensalidade reduzida (group_settings.avulso_fee)
--                  E o valor do convidado em cada jogo que confirma.
--   convidado   -> não paga mensalidade, paga o valor do jogo quando vai.
--   inativo     -> já jogou, parou de ir. Não paga nada e sai das listas
--                  de jogo; o histórico fica (é o mesmo "arquivado").
--
-- A categoria é separada do papel (admin/jogador): o admin também é
-- mensalista, avulso etc.
-- ============================================================

alter table public.group_members
  add column if not exists categoria text not null default 'jogador'
  check (categoria in ('jogador', 'mensalista', 'avulso', 'convidado', 'inativo'));

alter table public.group_settings
  add column if not exists avulso_fee numeric;

-- Ponto de partida: quem entrou pelo link do jogo é convidado; quem estava
-- arquivado é inativo. O resto fica "jogador" até ser classificado.
update public.group_members set categoria = 'convidado' where is_guest and status <> 'inactive';
update public.group_members set categoria = 'inativo' where status = 'inactive';

-- Categoria "inativo" e situação "inactive" andam juntas, venham de onde
-- vierem: o botão de excluir arquiva (status), a tela nova escolhe a
-- categoria. Assim nenhuma das duas fica desencontrada da outra.
create or replace function public.tg_membro_categoria()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if tg_op = 'INSERT' then
    if new.is_guest and new.categoria = 'jogador' then
      new.categoria := 'convidado';
    end if;
    if new.status = 'inactive' then
      new.categoria := 'inativo';
    end if;
    return new;
  end if;

  if new.categoria is distinct from old.categoria then
    if new.categoria = 'inativo' then
      new.status := 'inactive';
    elsif old.categoria = 'inativo' and new.status = 'inactive' then
      new.status := 'active';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'inactive' then
      new.categoria := 'inativo';
    elsif old.status = 'inactive' and new.categoria = 'inativo' then
      new.categoria := case when new.is_guest then 'convidado' else 'jogador' end;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_membro_categoria on public.group_members;
create trigger trg_membro_categoria
  before insert or update of categoria, status on public.group_members
  for each row execute function public.tg_membro_categoria();

-- Cobrança do jogo para avulso e convidado, num lugar só: vale para a lista
-- pública, para o app e para o admin respondendo por alguém.
--   * confirmou ("yes")       -> uma cobrança pendente do valor do convidado,
--                                se ainda não houver cobrança daquele jogo.
--   * desistiu depois         -> sai só a cobrança PENDENTE, sem comprovante.
--                                Paga ou com comprovante nunca é apagada.
create or replace function public.tg_cobrar_jogo_por_categoria()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  cat text;
  valor numeric;
  quando date;
begin
  if new.tournament_id is null then
    return new;
  end if;

  if new.status = 'yes'
     and (tg_op = 'INSERT' or old.status is distinct from 'yes') then
    select categoria into cat from group_members where id = new.member_id;
    if cat not in ('avulso', 'convidado') then
      return new;
    end if;

    select gs.guest_fee, t.date into valor, quando
    from tournaments t
    left join group_settings gs on gs.group_id = t.group_id
    where t.id = new.tournament_id;

    valor := coalesce(valor, 0);
    quando := coalesce(quando, current_date);

    if valor > 0 and not exists (
      select 1 from payments p
      where p.member_id = new.member_id
        and p.tournament_id = new.tournament_id
        and coalesce(p.kind, '') <> 'churrasco'
    ) then
      insert into payments (group_id, member_id, amount, reference_month, due_date, status, tournament_id, kind)
      values (new.group_id, new.member_id, valor, date_trunc('month', quando)::date, quando, 'pending', new.tournament_id, cat);
    end if;

  elsif tg_op = 'UPDATE' and old.status = 'yes' and new.status is distinct from 'yes' then
    delete from payments p
    where p.member_id = new.member_id
      and p.tournament_id = new.tournament_id
      and p.kind in ('avulso', 'convidado')
      and p.status = 'pending'
      and p.receipt_url is null
      and p.paid_at is null;
  end if;

  return new;
end;
$$;

revoke all on function public.tg_cobrar_jogo_por_categoria() from public, anon, authenticated;

drop trigger if exists trg_cobrar_jogo_por_categoria on public.attendance;
create trigger trg_cobrar_jogo_por_categoria
  after insert or update of status on public.attendance
  for each row execute function public.tg_cobrar_jogo_por_categoria();
