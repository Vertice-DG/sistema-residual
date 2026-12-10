import { demoRevenueSource } from "@/lib/demo-orders";
import { PriceNoteField } from "@/components/proposals/PriceNoteField";
import { SupplierNotes, ExpenseImport } from "./SupplierNotes";
import { toast } from "sonner";
import type { ExpenseFields } from "@/lib/expense-document";
import { useState } from "react";
import { shortDate, todayIso } from "@/lib/proposals";
import { ReceiptList } from "./ContractRevenue";
import { Button } from "@/components/ui/button";

export function RevenueReview({ initialTab }: { initialTab: string }) {
  const [portal, setPortal] = useState(false);
  const tab = initialTab;
  const [note, setNote] = useState("");
  const [bill, setBill] = useState<ExpenseFields | null>(null);

  const [source] = useState(demoRevenueSource);
  return (
    <main className="mx-auto max-w-[1500px] space-y-5 p-4 sm:p-6">
      <p className="text-xs text-muted-foreground">Dados de teste · demonstração local</p>
      {tab === "Receitas" && (
        <Button variant="outline" onClick={() => setPortal(!portal)}>
          {portal ? "Voltar às receitas" : "Ver como cliente"}
        </Button>
      )}
      <h1 className="text-3xl font-bold">{portal ? "Portal do cliente" : tab}</h1>
      {portal && (
        <section>
          <h2 className="font-semibold">Contrato ativo</h2>
          <p>
            {source.contract_number} · {source.client_name}
          </p>
        </section>
      )}
      {(tab === "Receitas" || portal) && (
        <ReceiptList
          key={tab}
          scope="demo-dec10"
          clientOnly={portal}
          contracts={portal ? undefined : [source]}
        />
      )}
      {tab === "Despesas" && (
        <>
          <SupplierNotes scope="demo-dec10" onBill={(n) => setBill(n)} />
          {bill && (
            <div className="rounded-lg border p-4 space-y-3">
              <h2 className="font-semibold">Conferência do boleto</h2>
              <ExpenseImport
                label="Ler boleto"
                onFile={(_, f) =>
                  setBill({
                    ...bill,
                    value: f.value || bill.value,
                    due_on: f.due_on || bill.due_on,
                  })
                }
              />
              <p>
                {bill.counterparty} · {bill.description}
              </p>
              <p>
                Valor: {bill.value || "A conferir"} · Vencimento:{" "}
                {bill.due_on ? shortDate(bill.due_on) : "A conferir"}
              </p>
            </div>
          )}
        </>
      )}
      {tab === "Proposta" && (
        <div className="rounded-lg border p-4 space-y-4">
          <h2 className="font-semibold">Preços · Resíduo Classe I</h2>
          <p>Mix de sólidos · R$ 2,40 por kg</p>
          <p>Frete · R$ 1.750,00 por viagem</p>
          <PriceNoteField value={note} onChange={setNote} />
          <Button
            onClick={async () => {
              try {
                const { buildProposalPdf } = await import("@/lib/proposal-pdf");
                const pdf = await buildProposalPdf({
                  ...source,
                  issued_on: todayIso(),
                  issue_city: "Cubatão",
                  validity_days: 30,
                  subject: "Destinação de resíduos",
                  client_cnpj: "",
                  client_city: "",
                  client_phone: "",
                  client_email: "",
                  client_contact: "",
                  content: {
                    ...source.content,
                    price_note: note,
                    extra_notes: "Observação final da proposta de demonstração.",
                  },
                });
                const url = URL.createObjectURL(pdf),
                  link = document.createElement("a");
                link.href = url;
                link.download = "Proposta-demonstracao.pdf";
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 30000);
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            Baixar PDF de teste
          </Button>
        </div>
      )}
    </main>
  );
}
