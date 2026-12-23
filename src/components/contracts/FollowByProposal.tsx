import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Handshake } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { commercialRpc } from "@/lib/commercial-clients";
import { table } from "@/lib/company";
import { parseMoney } from "@/lib/proposals";
import { suggestedEnd } from "@/lib/follow-by-proposal";
import { todaySaoPaulo } from "./contract-status";

const selectClass = "h-11 w-full rounded-md border bg-background px-3 text-base md:h-10 md:text-sm";

/**
 * Proposta aprovada sem contrato assinado: o cliente segue pelos valores e
 * termos da proposta. Registra a vigência e, se houver, a cobrança fixa.
 */
export function FollowByProposal({
  id,
  context,
  onDone,
}: {
  id: string;
  context: string;
  onDone?: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [startsOn, setStartsOn] = useState(todaySaoPaulo);
  const [endsOn, setEndsOn] = useState("");
  const [billingMode, setBillingMode] = useState<"measured" | "fixed">("measured");
  const [frequency, setFrequency] = useState<"once" | "monthly">("monthly");
  const [amount, setAmount] = useState("");
  const [firstDue, setFirstDue] = useState("");
  const [method, setMethod] = useState<"Boleto" | "Transferência">("Boleto");
  const [term, setTerm] = useState<number | null>(null);

  async function start() {
    setOpen(true);
    const today = todaySaoPaulo();
    setStartsOn(today);
    const { data } = await table("proposals").select("content").eq("id", id).maybeSingle();
    const months = Number((data?.content as { term_months?: unknown } | null)?.term_months) || null;
    setTerm(months);
    setEndsOn(suggestedEnd(today, months));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const cents = billingMode === "fixed" ? Math.round((parseMoney(amount) ?? 0) * 100) : 0;
    if (billingMode === "fixed" && cents <= 0) {
      toast.error("Informe o valor da parcela.");
      return;
    }
    setBusy(true);
    try {
      await commercialRpc("follow_by_proposal", {
        target: id,
        first_day: startsOn,
        last_day: endsOn,
        billing:
          billingMode === "fixed"
            ? {
                mode: "fixed",
                frequency,
                amount_cents: String(cents),
                first_due: firstDue,
                method,
              }
            : null,
      });
      await Promise.all(
        ["contract-register", "receivables", "contract-receipts"].map((key) =>
          qc.invalidateQueries({ queryKey: [key] }),
        ),
      );
      toast.success("Cliente ativo pela proposta.");
      setOpen(false);
      onDone?.(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível seguir pela proposta.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => void start()}>
        <Handshake className="size-4" />
        Seguir sem contrato (vale a proposta)
      </Button>
      <Dialog open={open} onOpenChange={(v) => !busy && setOpen(v)}>
        <DialogContent className="sm:max-w-lg">
          <DialogTitle>Seguir sem contrato</DialogTitle>
          <DialogDescription>
            {context}. Valem os valores e os termos da proposta aprovada. O cliente fica ativo como
            "Por proposta · sem contrato assinado".
          </DialogDescription>
          <form className="space-y-4" onSubmit={submit}>
            <fieldset disabled={busy} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm font-medium">
                  Início
                  <Input
                    type="date"
                    required
                    className="h-11 md:h-10"
                    value={startsOn}
                    onChange={(e) => {
                      setStartsOn(e.target.value);
                      if (e.target.value) setEndsOn(suggestedEnd(e.target.value, term));
                    }}
                  />
                </label>
                <label className="grid gap-1.5 text-sm font-medium">
                  Fim da vigência
                  <Input
                    type="date"
                    required
                    min={startsOn}
                    className="h-11 md:h-10"
                    value={endsOn}
                    onChange={(e) => setEndsOn(e.target.value)}
                  />
                </label>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  {term
                    ? `Sugerido pelo prazo da proposta: ${term} ${term === 1 ? "mês" : "meses"}.`
                    : "A proposta não informa prazo; sugerimos 12 meses."}
                </p>
              </div>
              <section className="space-y-3 rounded-xl border p-4">
                <h3 className="text-sm font-semibold">Cobrança</h3>
                <label className="grid gap-1.5 text-sm">
                  Como será cobrado?
                  <select
                    className={selectClass}
                    value={billingMode}
                    onChange={(e) => setBillingMode(e.target.value as "measured" | "fixed")}
                  >
                    <option value="measured">Por execução / kg / troca / retirada</option>
                    <option value="fixed">Valor fixo acordado</option>
                  </select>
                </label>
                {billingMode === "fixed" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1.5 text-sm">
                      Valor por parcela (R$)
                      <Input
                        required
                        inputMode="decimal"
                        className="h-11 md:h-10"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </label>
                    <label className="grid gap-1.5 text-sm">
                      Frequência
                      <select
                        className={selectClass}
                        value={frequency}
                        onChange={(e) => setFrequency(e.target.value as "once" | "monthly")}
                      >
                        <option value="monthly">Mensal até o fim da vigência</option>
                        <option value="once">Cobrança única</option>
                      </select>
                    </label>
                    <label className="grid gap-1.5 text-sm">
                      Primeiro vencimento
                      <Input
                        type="date"
                        required
                        min={startsOn}
                        max={endsOn}
                        className="h-11 md:h-10"
                        value={firstDue}
                        onChange={(e) => setFirstDue(e.target.value)}
                      />
                    </label>
                    <label className="grid gap-1.5 text-sm">
                      Forma de pagamento
                      <select
                        className={selectClass}
                        value={method}
                        onChange={(e) => setMethod(e.target.value as "Boleto" | "Transferência")}
                      >
                        <option>Boleto</option>
                        <option>Transferência</option>
                      </select>
                    </label>
                    <p className="text-xs text-muted-foreground sm:col-span-2">
                      As parcelas entram em Contas a receber agora, do primeiro vencimento até o fim
                      da vigência. Isso não emite boleto bancário.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Os serviços executados entram na conferência de cobrança do financeiro, como nos
                    contratos assinados.
                  </p>
                )}
              </section>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancelar
                </Button>
                <Button>{busy ? "Salvando…" : "Ativar pela proposta"}</Button>
              </div>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
