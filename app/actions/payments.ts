"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

// Gera cobranças do mês para TODOS os jogadores ativos do grupo (roster).
export async function generateMonthlyCharges(
  groupId: string,
  formData: FormData
) {
  const supabase = await createClient();
  const month = String(formData.get("month") || "");
  if (!month) return;
  const referenceMonth = `${month}-01`;

  const { data: settings } = await supabase
    .from("group_settings")
    .select("monthly_fee, avulso_fee, due_day")
    .eq("group_id", groupId)
    .single();

  const amount = Number(settings?.monthly_fee || 0);
  const valorAvulso = Number(settings?.avulso_fee || 0);
  const dueDay = Number(settings?.due_day || 10);
  const dueDate = `${month}-${String(dueDay).padStart(2, "0")}`;

  // Quem paga mensalidade: jogador (ainda não classificado) e mensalista
  // pagam a cheia; avulso paga a reduzida. Convidado e inativo não pagam
  // mensalidade — convidado paga por jogo, quando confirma.
  const { data: members } = await supabase
    .from("group_members")
    .select("id, categoria")
    .eq("group_id", groupId)
    .eq("status", "active")
    .eq("is_guest", false)
    .in("categoria", ["jogador", "mensalista", "avulso"]);

  // Quem já tem a mensalidade do mês fica de fora. Não dá para usar
  // ON CONFLICT aqui: o índice único de mensalidade é parcial (só vale quando
  // a cobrança não é de jogo), e o Postgres não infere conflito por índice
  // parcial.
  const { data: existentes } = await supabase
    .from("payments")
    .select("member_id")
    .eq("group_id", groupId)
    .eq("reference_month", referenceMonth)
    .is("tournament_id", null);
  const jaTem = new Set((existentes ?? []).map((p) => p.member_id));

  const faltando = (members ?? []).filter((m) => !jaTem.has(m.id));
  // Avulso sem valor configurado não ganha cobrança de R$ 0: fica de fora e a
  // tela avisa para preencher em Configurações.
  const semValorAvulso = valorAvulso > 0
    ? 0
    : faltando.filter((m) => m.categoria === "avulso").length;
  const rows = faltando
    .filter((m) => m.categoria !== "avulso" || valorAvulso > 0)
    .map((m) => ({
      group_id: groupId,
      member_id: m.id,
      amount: m.categoria === "avulso" ? valorAvulso : amount,
      reference_month: referenceMonth,
      due_date: dueDate,
      status: "pending" as const,
      kind: "mensalidade",
    }));

  if (rows.length) {
    const { error } = await supabase.from("payments").insert(rows);
    if (error) return { error: error.message };
  }

  revalidatePath(`/app/groups/${groupId}/payments`);
  const avulsos = rows.filter((r) => r.amount === valorAvulso && valorAvulso !== amount).length;
  return {
    ok: true,
    criadas: rows.length,
    valor: amount,
    avulsos: valorAvulso !== amount ? avulsos : 0,
    valorAvulso,
    semValorAvulso,
  };
}

// Inclui UMA cobrança manual para um jogador.
export async function addPayment(groupId: string, formData: FormData) {
  const supabase = await createClient();
  const memberId = String(formData.get("member_id") || "");
  const amount = Number(formData.get("amount") || 0);
  const month = String(formData.get("month") || "");
  const status = String(formData.get("status") || "pending");
  const dueDate = String(formData.get("due_date") || "") || null;
  if (!memberId || !month) {
    return { error: "Escolha o jogador e o mês." };
  }
  const referenceMonth = `${month}-01`;

  const { error } = await supabase.from("payments").insert({
    group_id: groupId,
    member_id: memberId,
    amount,
    reference_month: referenceMonth,
    due_date: dueDate,
    status,
    paid_at: status === "paid" ? new Date().toISOString() : null,
  });
  if (error) {
    if (error.code === "23505")
      return { error: "Esse jogador já tem cobrança nesse mês." };
    return { error: error.message };
  }
  revalidatePath(`/app/groups/${groupId}/payments`);
  return { ok: true };
}

// Edita valor / status / vencimento de uma cobrança.
export async function updatePayment(
  groupId: string,
  paymentId: string,
  patch: { amount?: number; status?: string; due_date?: string | null }
) {
  const supabase = await createClient();
  const update: any = {};
  if (patch.amount !== undefined) update.amount = patch.amount;
  if (patch.due_date !== undefined) update.due_date = patch.due_date || null;
  if (patch.status !== undefined) {
    update.status = patch.status;
    update.paid_at = patch.status === "paid" ? new Date().toISOString() : null;
  }
  const { error } = await supabase
    .from("payments")
    .update(update)
    .eq("id", paymentId);
  if (error) return { error: error.message };
  revalidatePath(`/app/groups/${groupId}/payments`);
  return { ok: true };
}

export async function setPaymentStatus(
  groupId: string,
  paymentId: string,
  status: string
) {
  return updatePayment(groupId, paymentId, { status });
}

export async function deletePayment(groupId: string, paymentId: string) {
  const supabase = await createClient();
  await supabase.from("payments").delete().eq("id", paymentId);
  revalidatePath(`/app/groups/${groupId}/payments`);
}
