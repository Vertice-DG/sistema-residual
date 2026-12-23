/**
 * Operacional: operações por cliente, independentes de proposta e contrato.
 * Itinerário (entregas programadas), fichas de entrega e trocas e retiradas.
 * As fichas antigas presas às propostas continuam guardadas no banco.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, MapPin, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { shortDate, todayIso } from "@/lib/proposals";
import {
  NewOperation,
  type NewMode,
  OperationDetail,
  OperationsItinerary,
  operationCode,
  statusLabel,
  useOperations,
  type OperationSummary,
} from "@/components/operations/StandaloneOperations";

type Stage = "itinerario" | "entregas" | "movimentos";
export const Route = createFileRoute("/_app/operacional")({
  component: Operations,
  validateSearch: (s: Record<string, unknown>): { etapa?: Stage } => ({
    etapa: ["entregas", "itinerario", "movimentos"].includes(String(s.etapa))
      ? (String(s.etapa) as Stage)
      : undefined,
  }),
});

function Operations() {
  const search = Route.useSearch();
  const [tab, setTab] = useState<Stage>(search.etapa ?? "entregas");
  const [creating, setCreating] = useState<null | NewMode>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    if (search.etapa) setTab(search.etapa);
  }, [search.etapa]);
  const changeTab = (next: string) => {
    setTab(next as Stage);
    setCreating(null);
    setOpenId(null);
  };
  return (
    <main className="mx-auto max-w-4xl space-y-4 p-4 pb-28 sm:p-6">
      <h1 className="text-2xl font-bold">Operacional</h1>
      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList aria-label="Operacional" className="h-auto flex-wrap justify-start">
          <TabsTrigger value="itinerario">Itinerário</TabsTrigger>
          <TabsTrigger value="entregas">Fichas de entrega</TabsTrigger>
          <TabsTrigger value="movimentos">Trocas e retiradas</TabsTrigger>
        </TabsList>
        <TabsContent value={tab}>
          {creating ? (
            <NewOperation
              initialMode={creating}
              modes={
                creating === "troca" || creating === "retirada"
                  ? ["troca", "retirada"]
                  : ["agora", "programar"]
              }
              onCancel={() => setCreating(null)}
              onCreated={(id) => {
                setCreating(null);
                setOpenId(id);
              }}
            />
          ) : openId && tab !== "movimentos" ? (
            <OperationDetail key={openId} id={openId} onBack={() => setOpenId(null)} />
          ) : tab === "itinerario" ? (
            <OperationsItinerary onOpen={setOpenId} onSchedule={() => setCreating("programar")} />
          ) : tab === "entregas" ? (
            <Deliveries onOpen={setOpenId} onNew={() => setCreating("agora")} />
          ) : (
            <Movements selected={openId} onSelect={setOpenId} onNew={() => setCreating("troca")} />
          )}
        </TabsContent>
      </Tabs>
    </main>
  );
}

function OperationRow({ o, onOpen }: { o: OperationSummary; onOpen: (id: string) => void }) {
  return (
    <li>
      <button
        className="flex w-full items-center gap-3 p-4 text-left hover:bg-muted/40"
        onClick={() => onOpen(o.id)}
      >
        <span className="min-w-0 flex-1">
          <strong className="block text-sm">{o.client_name}</strong>
          <span className="flex items-start gap-1 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 size-4 shrink-0" />
            {o.address || "Endereço a informar"}
          </span>
          <span className="text-xs text-muted-foreground">
            {[
              operationCode(o.number),
              o.contract_number && "Contrato " + o.contract_number,
              o.equipment,
              o.status === "programada" && o.plan
                ? `para ${shortDate(o.plan.date)}${o.plan.time ? " às " + o.plan.time : ""}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <span className="text-xs font-medium text-primary">{statusLabel[o.status]}</span>
        <ChevronRight className="size-4 shrink-0" />
      </button>
    </li>
  );
}

function Deliveries({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const [all, setAll] = useState(false);
  const { operations, isPending, isError, refetch } = useOperations();
  const today = todayIso();
  // Do dia: entregas programadas até hoje ainda pendentes e as entregues hoje.
  const rows = useMemo(
    () =>
      all
        ? operations
        : operations.filter(
            (o) =>
              (o.status === "programada" && (o.plan?.date ?? "") <= today) ||
              o.delivered_on === today,
          ),
    [operations, all, today],
  );
  return (
    <section className="space-y-4 pt-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{all ? "Todas as operações" : "Entregas do dia"}</h2>
          <p className="text-xs text-muted-foreground">
            {all ? "Histórico e pendências" : "Pendentes e concluídas em " + shortDate(today)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={onNew}>
            <Plus className="size-4" />
            Nova operação
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAll(!all)}>
            {all ? "Ver entregas do dia" : "Ver todas"}
          </Button>
        </div>
      </header>
      {isError ? (
        <p role="alert">
          Não foi possível carregar as operações.{" "}
          <Button variant="outline" onClick={() => refetch()}>
            Tentar novamente
          </Button>
        </p>
      ) : isPending ? (
        "Carregando operações…"
      ) : !rows.length ? (
        <p className="rounded-xl border p-4">
          {all ? "Nenhuma operação registrada ainda." : "Nenhuma entrega para hoje."}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((o) => (
            <OperationRow key={o.id} o={o} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Movements({
  selected,
  onSelect,
  onNew,
}: {
  selected: string | null;
  onSelect: (id: string | null) => void;
  onNew: () => void;
}) {
  const { operations, isPending, isError, refetch } = useOperations();
  const inField = operations.filter((o) => o.status === "entrega" || o.status === "troca");
  const closed = operations.filter((o) => o.status === "retirada");
  const current = selected ?? inField[0]?.id ?? null;
  return (
    <section className="space-y-4 pt-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Escolha a operação com equipamento no cliente.
        </p>
        <Button size="sm" variant="outline" onClick={onNew}>
          <Plus className="size-4" />
          Troca ou retirada sem entrega no sistema
        </Button>
      </header>
      {isError ? (
        <p role="alert">
          Não foi possível carregar as operações.{" "}
          <Button variant="outline" onClick={() => refetch()}>
            Tentar novamente
          </Button>
        </p>
      ) : isPending ? (
        "Carregando operações…"
      ) : !inField.length && !closed.length ? (
        <div className="space-y-3 rounded-xl border p-4">
          <p className="text-sm">Nenhuma caçamba entregue pelo sistema ainda.</p>
          <p className="text-sm text-muted-foreground">
            Se a caçamba já estava no cliente, registre a troca ou a retirada direto.
          </p>
          <Button className="h-12 w-full sm:h-10 sm:w-auto" onClick={onNew}>
            <Plus className="size-4" />
            Registrar troca ou retirada
          </Button>
        </div>
      ) : (
        <>
          <label className="grid gap-1.5 text-sm font-medium">
            Cliente e operação
            <select
              className="h-11 w-full rounded-md border bg-background px-3 text-base md:text-sm"
              value={current ?? ""}
              onChange={(e) => onSelect(e.target.value || null)}
            >
              {!current && <option value="">Selecione</option>}
              {inField.length > 0 && (
                <optgroup label="Equipamento no cliente">
                  {inField.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.client_name} · {operationCode(o.number)} · {o.equipment}
                    </option>
                  ))}
                </optgroup>
              )}
              {closed.length > 0 && (
                <optgroup label="Encerradas (retirada feita)">
                  {closed.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.client_name} · {operationCode(o.number)}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          {current && <OperationDetail key={current} id={current} />}
        </>
      )}
    </section>
  );
}
