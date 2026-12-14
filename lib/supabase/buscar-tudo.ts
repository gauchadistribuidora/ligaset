// O Supabase entrega no máximo 1.000 linhas por consulta, sem avisar: a lista
// chega "plausível" e com itens faltando. Esta função busca de mil em mil até
// acabar. A consulta precisa ter ordenação total (desempate por `id`), senão
// as páginas embaralham e uma linha aparece duas vezes ou some.
//
//   const pagamentos = await buscarTudo(() =>
//     supabase.from("payments").select("*").eq("group_id", id)
//       .order("reference_month", { ascending: false }).order("id")
//   );
const PAGINA = 1000;

export async function buscarTudo<T = any>(
  consulta: () => any
): Promise<T[]> {
  const tudo: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta().range(de, de + PAGINA - 1);
    if (error) throw error;
    const pagina = (data ?? []) as T[];
    tudo.push(...pagina);
    if (pagina.length < PAGINA) return tudo;
  }
}
