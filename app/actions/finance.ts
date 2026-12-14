"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { financeSummary, financeReportHtml } from "@/lib/finance";
import { CATEGORIAS_DESPESA, CATEGORIAS_RECEITA } from "@/lib/categorias";

// Categoria nova entra no cadastro do grupo assim que e usada — "acrescentar"
// acontece usando, sem precisar abrir outra tela. So admin escreve (RLS), entao
// se um jogador comum digitar algo o lancamento passa e a categoria nao entra.
async function registrarCategoria(
  supabase: any,
  groupId: string,
  kind: "receita" | "despesa",
  nome: string | null,
  padroes: string[],
  userId?: string
) {
  if (!nome) return;
  const jaEPadrao = padroes.some(
    (p) => p.toLowerCase() === nome.toLowerCase()
  );
  if (jaEPadrao) return;

  await supabase
    .from("finance_categories")
    .insert({ group_id: groupId, kind, name: nome, created_by: userId ?? null });
}

export async function excluirCategoria(groupId: string, id: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("finance_categories")
    .delete()
    .eq("id", id)
    .eq("group_id", groupId);
  if (error) return { error: error.message };
  revalidatePath(`/app/groups/${groupId}/payments`);
  revalidatePath(`/app/groups/${groupId}/settings`);
  return { ok: true };
}

export async function adicionarCategoria(
  groupId: string,
  kind: "receita" | "despesa",
  nome: string
) {
  const supabase = await createClient();
  const limpo = nome.trim();
  if (limpo.length < 2) return { error: "Escreva o nome da categoria." };
  if (limpo.length > 40) return { error: "Nome muito longo." };

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase
    .from("finance_categories")
    .insert({ group_id: groupId, kind, name: limpo, created_by: user?.id ?? null });
  if (error) {
    if (error.code === "23505") return { error: "Essa categoria já existe." };
    return { error: error.message };
  }

  revalidatePath(`/app/groups/${groupId}/payments`);
  revalidatePath(`/app/groups/${groupId}/settings`);
  return { ok: true };
}

// Congela os numeros do mes. O relatorio e sempre do momento atual: lancar uma
// despesa antiga muda o passado, e prestacao de contas nao pode mudar.
export async function fecharMes(
  groupId: string,
  mes: string,
  nota: string
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Faca login." };

  const { data: eu } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!["owner", "admin"].includes(eu?.role ?? "")) {
    return { error: "So o dono ou um administrador pode fechar o mes." };
  }

  // Só fecha mês que já terminou: fechado no meio, congela números que ainda
  // vão mudar (novembro foi fechado em branco assim).
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  if (!/^\d{4}-\d{2}$/.test(mes) || mes >= hoje.slice(0, 7)) {
    return {
      error: "Só dá para fechar um mês que já terminou. O mês corrente fecha a partir do dia 1º do mês que vem.",
    };
  }

  // Quem soma é o banco (financeiro_resumo): mesma conta da tela.
  const { data: resumo, error: erroResumo } = await supabase.rpc("financeiro_resumo", {
    p_group: groupId,
    p_mes: `${mes}-01`,
  });
  if (erroResumo || !resumo) {
    return { error: `Não consegui calcular o mês. Nada foi fechado. (${erroResumo?.message ?? "sem resposta"})` };
  }
  const r = resumo as Record<string, any>;
  const saldoInicial = Number(r.saldo_inicial ?? 0);
  const entradas = Number(r.entradas_mes ?? 0);
  const saidas = Number(r.saidas_mes ?? 0);

  const { error } = await supabase.from("month_closings").insert({
    group_id: groupId,
    reference_month: `${mes}-01`,
    saldo_inicial: saldoInicial,
    entradas,
    saidas,
    saldo_final: saldoInicial + entradas - saidas,
    nota: nota.trim() || null,
    closed_by: user.id,
  });
  if (error) return { error: error.message };

  revalidatePath(`/app/groups/${groupId}/payments`);
  return { ok: true };
}

export async function reabrirMes(groupId: string, id: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("month_closings")
    .delete()
    .eq("id", id)
    .eq("group_id", groupId);
  if (error) return { error: error.message };
  revalidatePath(`/app/groups/${groupId}/payments`);
  return { ok: true };
}

// Receita lancada na mao: rifa, patrocinio, venda de camiseta. O que entra e
// nao passa pela mensalidade.
export async function addRevenue(groupId: string, formData: FormData) {
  const supabase = await createClient();
  const description = String(formData.get("description") || "").trim();
  const amount = Number(formData.get("amount") || 0);
  const revenue_date = String(formData.get("revenue_date") || "").trim();
  const bruta = String(formData.get("category") || "").trim();
  const category = bruta && bruta !== "__outra__" ? bruta : null;

  if (!description) return { error: "Descreva a receita." };
  if (!category) return { error: "Escolha a categoria da receita (ou escreva uma nova em “Outra”)." };
  if (!(amount > 0)) return { error: "Informe um valor maior que zero." };

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const row: any = {
    group_id: groupId,
    description,
    amount,
    category,
    created_by: user?.id ?? null,
  };
  if (revenue_date) row.revenue_date = revenue_date;

  const { error } = await supabase.from("revenues").insert(row);
  if (error) return { error: error.message };

  await registrarCategoria(
    supabase,
    groupId,
    "receita",
    category,
    CATEGORIAS_RECEITA,
    user?.id
  );

  revalidatePath(`/app/groups/${groupId}/payments`);
  return { ok: true };
}

export async function deleteRevenue(groupId: string, id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("revenues").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/app/groups/${groupId}/payments`);
  return { ok: true };
}

export async function addExpense(groupId: string, formData: FormData) {
  const supabase = await createClient();
  const description = String(formData.get("description") || "").trim();
  const amount = Number(formData.get("amount") || 0);
  const expense_date = String(formData.get("expense_date") || "").trim();
  const bruta = String(formData.get("category") || "").trim();
  const category = bruta && bruta !== "__outra__" ? bruta : null;

  if (!description) return { error: "Descreva a despesa." };
  if (!category) return { error: "Escolha a categoria da despesa (ou escreva uma nova em “Outra”)." };
  if (!(amount > 0)) return { error: "Informe um valor maior que zero." };

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const row: any = {
    group_id: groupId,
    description,
    amount,
    category,
    created_by: user?.id ?? null,
  };
  if (expense_date) row.expense_date = expense_date;

  const { error } = await supabase.from("expenses").insert(row);
  if (error) return { error: error.message };

  await registrarCategoria(
    supabase,
    groupId,
    "despesa",
    category,
    CATEGORIAS_DESPESA,
    user?.id
  );

  revalidatePath(`/app/groups/${groupId}/payments`);
  return { ok: true };
}

export async function deleteExpense(groupId: string, expenseId: string) {
  const supabase = await createClient();
  await supabase.from("expenses").delete().eq("id", expenseId);
  revalidatePath(`/app/groups/${groupId}/payments`);
}

// Envia o relatório financeiro por e-mail para os membros do grupo (com e-mail).

// Corrigir um lançamento (descrição, valor, data, categoria) sem precisar
// excluir e lançar de novo. Só administrador (RLS de expenses/revenues).
export async function editarLancamento(
  groupId: string,
  tipo: "despesa" | "receita",
  id: string,
  dados: { descricao: string; valor: string; data: string; categoria: string }
) {
  const supabase = await createClient();
  const descricao = dados.descricao.trim();
  const valor = Number(String(dados.valor).replace(",", "."));
  const categoria = dados.categoria.trim();
  if (!descricao) return { error: "Escreva a descrição." };
  if (!(valor > 0)) return { error: "Informe um valor maior que zero." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dados.data)) return { error: "Informe a data." };
  if (!categoria || categoria === "__outra__") return { error: "Escolha a categoria." };

  const tabela = tipo === "despesa" ? "expenses" : "revenues";
  const campoData = tipo === "despesa" ? "expense_date" : "revenue_date";
  const { data, error } = await supabase
    .from(tabela)
    .update({ description: descricao, amount: valor, [campoData]: dados.data, category: categoria })
    .eq("id", id)
    .eq("group_id", groupId)
    .select("id");
  if (error) return { error: `Não consegui salvar. Nada foi alterado. (${error.message})` };
  if (!data?.length) return { error: "Só o administrador do grupo pode corrigir lançamentos." };

  const {
    data: { user },
  } = await supabase.auth.getUser();
  await registrarCategoria(
    supabase,
    groupId,
    tipo,
    categoria,
    tipo === "despesa" ? CATEGORIAS_DESPESA : CATEGORIAS_RECEITA,
    user?.id
  );
  revalidatePath(`/app/groups/${groupId}/payments`);
  return { ok: true };
}

// Classifica o que ficou em branco: tipo da cobrança e categoria da despesa.
// O banco só grava onde estava vazio e nunca mexe em valor, data ou status.
export async function classificarLancamentos(
  groupId: string,
  cobrancas: { id: string; tipo: string }[],
  despesas: { id: string; categoria: string }[]
) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("financeiro_classificar", {
    p_group: groupId,
    p_cobrancas: cobrancas,
    p_despesas: despesas,
  });
  if (error) return { error: `Não consegui classificar. Nada foi alterado. (${error.message})` };
  const res = data as { ok?: boolean; error?: string; cobrancas?: number; despesas?: number };
  if (res?.error) return { error: res.error };
  for (const d of despesas) {
    if (d.categoria) {
      await registrarCategoria(supabase, groupId, "despesa", d.categoria.trim(), CATEGORIAS_DESPESA);
    }
  }
  revalidatePath(`/app/groups/${groupId}/payments`);
  return { ok: true, cobrancas: res?.cobrancas ?? 0, despesas: res?.despesas ?? 0 };
}
