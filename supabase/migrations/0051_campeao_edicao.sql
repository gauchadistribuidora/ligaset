-- ============================================================
-- 0051: edição do torneio no mural dos campeões ("1º Torneio").
--       Número, para ordenar e montar o texto do WhatsApp. Opcional:
--       torneio avulso (de fora do grupo) não tem edição.
-- ============================================================

alter table public.champions
  add column if not exists edicao integer check (edicao is null or edicao between 1 and 999);

-- Ponto de partida: o título já trazia a edição em romano ("VII TORNEIO
-- INTERNO DO CARTEL") ou em número ("8º Torneio"). Só preenche o que está
-- vazio; o resto o admin escreve na tela.
update public.champions c
set edicao = n
from generate_series(1, 100) n
where c.edicao is null
  and upper(split_part(btrim(c.titulo), ' ', 1)) = btrim(to_char(n, 'RN'));

update public.champions
set edicao = substring(btrim(titulo) from '^(\d{1,3})\s*[º°ªo]?(?:\s|$)')::int
where edicao is null
  and btrim(titulo) ~ '^\d{1,3}\s*[º°ªo]?(\s|$)';
