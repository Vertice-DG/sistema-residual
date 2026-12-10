import { ContractValidation, DeliveryItinerary } from "@/components/operations/ContractValidation";
import { ContractDeliveryPreview } from "@/components/operations/ContractDeliveryPreview";
import { filterCustomerMode } from "@/lib/test-customers";
import { OperationalOrder, type EquipmentOrder } from "@/components/operations/OperationalOrder";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/use-auth";
import { useDataSource } from "@/hooks/use-data-source";
import { demoOrders, loadDemoOrder } from "@/lib/demo-orders";
import { deliveryAddress, type DeliveryPlan } from "@/lib/delivery-review";
import { DemoDeliveryDetails } from "@/components/operations/DemoDeliveryDetails";
import { table } from "@/lib/company";
import { MapPin, ChevronRight, ArrowLeft } from "lucide-react";
import { proposalCode, shortDate } from "@/lib/proposals";

export const Route = createFileRoute("/_app/operacional")({
  component: Operations,
  validateSearch: (s: Record<string, unknown>): { etapa?: string; contrato?: string } => ({
    etapa: ["validacao", "entregas", "itinerario", "movimentos"].includes(String(s.etapa))
      ? String(s.etapa)
      : undefined,
    contrato:
      typeof s.contrato === "string" && /^[0-9a-f-]{36}$/.test(s.contrato) ? s.contrato : undefined,
  }),
});
const pageSize = 25;
function Operations() {
  const search = Route.useSearch();
  const [tab, setTab] = useState(search.etapa ?? "entregas");
  useEffect(() => {
    if (search.etapa) setTab(search.etapa);
  }, [search.etapa]);
  return (
    <main className="mx-auto max-w-4xl space-y-4 p-4 pb-28 sm:p-6">
      <h1 className="text-2xl font-bold">Operacional</h1>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label="Operacional" className="h-auto flex-wrap justify-start">
          <TabsTrigger value="validacao">Contratos para validar</TabsTrigger>
          <TabsTrigger value="itinerario">Itinerário</TabsTrigger>
          <TabsTrigger value="entregas">Fichas de entrega</TabsTrigger>
          <TabsTrigger value="movimentos">Trocas e retiradas</TabsTrigger>
        </TabsList>
        <TabsContent key={tab} value={tab}>
          {tab === "validacao" ? (
            <ContractValidation initialId={search.contrato} />
          ) : tab === "itinerario" ? (
            <DeliveryItinerary onDelivery={() => setTab("entregas")} />
          ) : (
            <OrderWorkspace delivery={tab === "entregas"} />
          )}
        </TabsContent>
      </Tabs>
    </main>
  );
}
function OrderWorkspace({ delivery }: { delivery: boolean }) {
  const { user } = useAuth(),
    [page, setPage] = useState(0),
    [all, setAll] = useState(false),
    [selected, setSelected] = useState<EquipmentOrder | null>(null);
  const mode = useDataSource()?.mode ?? "real";
  const [testOrders] = useState(demoOrders);
  const examples = mode === "real" ? [] : testOrders;
  const [previousMode, setPreviousMode] = useState(mode);
  if (previousMode !== mode) {
    setPreviousMode(mode);
    setPage(0);
    setSelected(null);
  }
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
  const local = useQuery({
    queryKey: ["operational-queue", "local", user?.id, mode, delivery, all, today],
    enabled: delivery && mode !== "real",
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 15000,
    queryFn: async () => {
      const demo: EquipmentOrder[] = [];
      if (delivery) {
        const records = await Promise.all(examples.map(loadDemoOrder));
        records.forEach(({ plan, received }, index) => {
          if (
            !plan ||
            (received &&
              !all &&
              new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
                new Date(received.at),
              ) !== today)
          )
            return;
          const { source } = examples[index];
          demo.push({
            id: source.id,
            number: source.number,
            year: source.year,
            client_name: source.client_name,
            subject: "Destinação de resíduos classe I",
            issued: true,
            revision: 1,
            service_address: deliveryAddress(plan),
            equipment: plan.equipment,
            site: null,
            residue: null,
            delivered: !!received,
            delivery_day: plan.date,
            exchange_price: null,
          });
        });
        demo.sort((a, b) => Number(a.delivered) - Number(b.delivered));
      }
      return demo;
    },
  });
  const demo = delivery && mode !== "real" ? (local.data ?? []) : [];
  const start = page * pageSize,
    end = start + pageSize;
  const localPage = demo.slice(start, end + 1);
  const queue = useQuery({
    queryKey: [
      "operational-queue",
      "stored",
      user?.id,
      mode,
      delivery,
      page,
      all,
      today,
      demo.length,
    ],
    enabled: (!delivery || mode === "real" || !local.isPending) && end >= demo.length,
    refetchInterval: 15000,
    refetchOnMount: "always",
    queryFn: async () => {
      const from = Math.max(0, start - demo.length),
        to = end - demo.length;
      let query = filterCustomerMode(table("delivery_workspace").select("*"), mode);
      if (delivery && !all) query = query.or("delivered.eq.false,delivery_day.eq." + today);
      if (!delivery) query = query.eq("delivered", true);
      const { data, error } = await query
        .order("delivered")
        .order("year", { ascending: false })
        .order("number", { ascending: false })
        .range(from, to);
      if (error) throw error;
      return data.map((row: EquipmentOrder & { delivery_plan?: DeliveryPlan }) =>
        row.delivery_plan && !row.delivered
          ? {
              ...row,
              service_address: deliveryAddress(row.delivery_plan),
              equipment: row.delivery_plan.equipment,
            }
          : row,
      ) as EquipmentOrder[];
    },
  });
  // Preserve the current form when another proposal arrives or the queue reorders.
  useEffect(() => {
    if (!delivery && !selected && queue.data?.[0]) setSelected(queue.data[0]);
  }, [delivery, selected, queue.data]);
  function changePage(n: number) {
    setSelected(null);
    setPage(n);
  }
  const pageRows = [...localPage, ...(queue.data ?? [])];
  const rows = pageRows.slice(0, pageSize);
  const options = selected && !rows.some((o) => o.id === selected.id) ? [selected, ...rows] : rows;
  const selectedDemo = examples.find((o) => o.source.id === selected?.id);
  if (delivery && selectedDemo)
    return <DemoDeliveryDetails order={selectedDemo} onClose={() => setSelected(null)} />;
  if (delivery && selected && "localDispatch" in selected)
    return <ContractDeliveryPreview id={selected.id} onClose={() => setSelected(null)} />;
  if (delivery && selected)
    return (
      <section className="space-y-4 pt-2">
        <Button variant="ghost" onClick={() => setSelected(null)}>
          <ArrowLeft />
          Voltar às entregas
        </Button>
        <OperationalOrder key={selected.id} order={selected} deliveryOnly />
      </section>
    );
  return (
    <section className="space-y-4 pt-2">
      {delivery && (
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">{all ? "Todas as entregas" : "Entregas do dia"}</h2>
            <p className="text-xs text-muted-foreground">
              {all ? "Histórico e pendências" : "Pendentes e concluídas em " + shortDate(today)}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setPage(0);
              setAll(!all);
            }}
          >
            {all ? "Ver entregas do dia" : "Ver todas"}
          </Button>
        </header>
      )}
      {local.isError && mode !== "real" && delivery && (
        <p role="alert">
          Não foi possível carregar as entregas locais de teste.{" "}
          <Button variant="outline" onClick={() => local.refetch()}>
            Tentar novamente
          </Button>
        </p>
      )}
      {queue.isError && (
        <p role="alert">
          Não foi possível carregar as fichas.{" "}
          <Button variant="outline" onClick={() => queue.refetch()}>
            Tentar novamente
          </Button>
        </p>
      )}
      {queue.isPending ? (
        "Carregando fichas…"
      ) : !options.length && !queue.isError ? (
        <p className="rounded-xl border p-4">
          {delivery
            ? "Nenhuma ficha encaminhada para entrega."
            : "Nenhuma entrega concluída nesta página."}
        </p>
      ) : null}
      {delivery && rows.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((o) => (
            <li key={o.id}>
              <button
                className="flex w-full items-center gap-3 p-4 text-left hover:bg-muted/40"
                onClick={() => setSelected(o)}
              >
                <span className="min-w-0 flex-1">
                  <strong className="block text-sm">{o.client_name}</strong>
                  <span className="flex items-start gap-1 text-sm text-muted-foreground">
                    <MapPin className="mt-0.5 size-4 shrink-0" />
                    {o.delivered_address ||
                      o.service_address ||
                      (o.site !== "sua área operacional" && o.site) ||
                      o.registered_address ||
                      "Endereço a informar"}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {[
                      examples.find((example) => example.source.id === o.id)?.source
                        .contract_number,
                      o.contract_number ? "Contrato " + o.contract_number : proposalCode(o),
                      o.delivered_equipment || o.equipment,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="text-xs font-medium text-primary">
                  {o.delivered ? "Entregue" : "Pendente"}
                </span>
                <ChevronRight className="size-4 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!delivery && !!options.length && (
        <label className="grid gap-1.5 text-sm font-medium">
          Cliente e proposta
          <select
            className="h-11 w-full rounded-md border bg-background px-3"
            value={selected?.id ?? options[0].id}
            onChange={(e) => setSelected(options.find((o) => o.id === e.target.value) ?? null)}
          >
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.client_name} · {o.contract_number || proposalCode(o)}
              </option>
            ))}
          </select>
        </label>
      )}
      {(page > 0 || pageRows.length > pageSize) && (
        <div className="flex gap-2">
          <Button variant="outline" disabled={!page} onClick={() => changePage(page - 1)}>
            Anterior
          </Button>
          <Button
            variant="outline"
            disabled={pageRows.length <= pageSize}
            onClick={() => changePage(page + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
      {selected && (
        <OperationalOrder
          key={selected.id}
          order={options.find((o) => o.id === selected.id) ?? selected}
          deliveryOnly={delivery}
        />
      )}
    </section>
  );
}
