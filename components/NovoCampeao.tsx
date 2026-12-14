"use client";

import { useState, useTransition } from "react";
import { adicionarCampeao, editarCampeao } from "@/app/actions/campeoes";

type Atleta = { id: string; name: string | null };

// Campeão já cadastrado, para abrir o formulário em modo de edição.
export type CampeaoInicial = {
  id: string;
  titulo: string;
  edicao: number | null;
  event_date: string | null;
  categoria: string | null;
  observacao: string | null;
  p1: Atleta | null;
  nome1: string | null;
  p2: Atleta | null;
  nome2: string | null;
};

export default function NovoCampeao({
  groupId,
  atletas,
  inicial,
  proximaEdicao,
  onFechar,
}: {
  groupId: string;
  atletas: Atleta[];
  inicial?: CampeaoInicial;
  proximaEdicao?: number | null;
  onFechar?: () => void;
}) {
  const editando = !!inicial;
  const [aberto, setAberto] = useState(editando);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [livre1, setLivre1] = useState(!!inicial && !inicial.p1 && !!inicial.nome1);
  const [livre2, setLivre2] = useState(!!inicial && !inicial.p2 && !!inicial.nome2);
  const formId = editando ? `form-campeao-${inicial!.id}` : "form-campeao";

  function fechar() {
    setAberto(false);
    onFechar?.();
  }

  if (!aberto) {
    return (
      <button onClick={() => setAberto(true)} className="btn-primary w-full">
        ＋ Cadastrar campeão
      </button>
    );
  }

  return (
    <form
      id={formId}
      action={(fd) => {
        setError(null);
        start(async () => {
          const res = editando
            ? await editarCampeao(groupId, inicial!.id, fd)
            : await adicionarCampeao(groupId, fd);
          if (res?.error) setError(res.error);
          else {
            if (!editando) {
              (document.getElementById(formId) as HTMLFormElement)?.reset();
              setLivre1(false);
              setLivre2(false);
            }
            fechar();
          }
        });
      }}
      className="card space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-slate-700">
          {editando ? "✎ Editar campeão" : "🏆 Cadastrar campeão"}
        </p>
        <button
          type="button"
          onClick={fechar}
          className="shrink-0 text-xs font-semibold text-slate-400"
        >
          Fechar
        </button>
      </div>

      <div className="grid grid-cols-[6rem_1fr] gap-3">
        <div>
          <label className="label">Edição</label>
          <div className="relative">
            <input
              name="edicao"
              type="number"
              inputMode="numeric"
              min={1}
              max={999}
              defaultValue={inicial ? inicial.edicao ?? "" : proximaEdicao ?? ""}
              placeholder="Ex: 8"
              className="input pr-6"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">
              º
            </span>
          </div>
        </div>
        <div>
          <label className="label">Torneio *</label>
          <input
            name="titulo"
            required
            maxLength={80}
            defaultValue={inicial?.titulo ?? ""}
            placeholder="Ex: VIII Torneio Interno"
            className="input"
          />
        </div>
      </div>
      <p className="-mt-2 text-xs text-slate-400">
        A edição monta a lista &quot;1º Torneio, 2º Torneio…&quot; do mural. Deixe
        em branco se não for um torneio numerado.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Data</label>
          <input
            name="event_date"
            type="date"
            defaultValue={inicial?.event_date ?? ""}
            className="input"
          />
        </div>
        <div>
          <label className="label">Categoria</label>
          <input
            name="categoria"
            maxLength={40}
            defaultValue={inicial?.categoria ?? ""}
            placeholder="Ex: Masculina B"
            className="input"
          />
        </div>
      </div>

      <Campeao
        indice={1}
        atletas={atletas}
        livre={livre1}
        setLivre={setLivre1}
        obrigatorio
        membro={inicial?.p1 ?? null}
        nome={inicial?.nome1 ?? null}
      />
      <Campeao
        indice={2}
        atletas={atletas}
        livre={livre2}
        setLivre={setLivre2}
        membro={inicial?.p2 ?? null}
        nome={inicial?.nome2 ?? null}
      />

      <div>
        <label className="label">Observação</label>
        <input
          name="observacao"
          maxLength={120}
          defaultValue={inicial?.observacao ?? ""}
          placeholder="Ex: virada na final, 7/6 no tie-break"
          className="input"
        />
      </div>

      <button disabled={pending} className="btn-primary w-full">
        {pending
          ? "Salvando..."
          : editando
          ? "Salvar alterações"
          : "Adicionar ao mural"}
      </button>

      {error && <p className="text-sm text-rose-500">{error}</p>}
    </form>
  );
}

// Quem jogou antes do app pode não ter cadastro — por isso o campo livre.
function Campeao({
  indice,
  atletas,
  livre,
  setLivre,
  obrigatorio,
  membro,
  nome,
}: {
  indice: 1 | 2;
  atletas: Atleta[];
  livre: boolean;
  setLivre: (v: boolean) => void;
  obrigatorio?: boolean;
  membro?: Atleta | null;
  nome?: string | null;
}) {
  // Campeão que saiu do grupo continua escolhido na edição, mesmo fora da
  // lista de ativos.
  const opcoes =
    membro && !atletas.some((a) => a.id === membro.id) ? [membro, ...atletas] : atletas;
  return (
    <div>
      <label className="label">
        {indice === 1 ? "Campeão *" : "Dupla (opcional)"}
      </label>
      {livre ? (
        <div className="flex gap-2">
          <input
            name={`nome${indice}`}
            maxLength={60}
            autoFocus={!nome}
            defaultValue={nome ?? ""}
            placeholder="Nome de quem não é do grupo"
            className="input flex-1"
          />
          <button
            type="button"
            onClick={() => setLivre(false)}
            className="btn-ghost shrink-0 !py-2 text-xs"
          >
            Ver lista
          </button>
        </div>
      ) : (
        <select
          name={`member${indice}_id`}
          defaultValue={membro?.id ?? ""}
          required={obrigatorio}
          onChange={(e) => {
            if (e.target.value === "__livre__") setLivre(true);
          }}
          className="input"
        >
          <option value="" disabled={obrigatorio}>
            {obrigatorio ? "Escolha o atleta..." : "Sem dupla"}
          </option>
          {opcoes.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name ?? "Atleta"}
            </option>
          ))}
          <option value="__livre__">Não é do grupo (escrever)...</option>
        </select>
      )}
    </div>
  );
}
