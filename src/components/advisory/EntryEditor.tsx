import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Calculator, Save } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { advisoryRpc } from "@/hooks/use-advisory";
import {
  FIELD_KEYS,
  FIELD_LABELS,
  MONTHS,
  emptyFields,
  inputCell,
  formFields,
  previousTotal,
  displayCell,
  type AdvisoryEntry,
  type AdvisoryReport,
  type FieldKey,
} from "@/lib/advisory";
import { selectableCatalog } from "@/lib/advisory-dashboard";

export function EntryEditor({
  report,
  clientName,
  month,
  entry,
  entries,
  onClose,
}: {
  report: AdvisoryReport;
  clientName: string;
  month: number;
  entry?: AdvisoryEntry;
  entries: AdvisoryEntry[];
  onClose: () => void;
}) {
  const [id] = useState(() => entry?.id ?? crypto.randomUUID());
  const [values, setValues] = useState<Record<FieldKey, string>>(() =>
    entry
      ? (Object.fromEntries(FIELD_KEYS.map((k) => [k, inputCell(entry.fields[k])])) as Record<
          FieldKey,
          string
        >)
      : emptyFields(clientName),
  );
  const [entryMonth, setMonth] = useState(entry?.month ?? month),
    [category, setCategory] = useState<string | null>(entry?.catalog_key ?? null),
    [dirty, setDirty] = useState(false);
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      advisoryRpc("save_advisory_entry", {
        report: report.id,
        target: id,
        expected_revision: entry?.revision ?? 0,
        entry_month: entryMonth,
        entry_fields: formFields(values),
        category,
      }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["advisory-entries"] }),
        qc.invalidateQueries({ queryKey: ["advisory-reports"] }),
      ]);
      toast.success("Lançamento salvo.");
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  const change = (k: FieldKey, value: string) => {
    setDirty(true);
    setValues((v) => ({ ...v, [k]: value }));
    if (["residue", "cadri", "destination"].includes(k)) setCategory(null);
  };
  const close = () => {
    if (!save.isPending && (!dirty || window.confirm("Descartar as alterações deste lançamento?")))
      onClose();
  };
  function choose(key: string) {
    const item = report.catalog.find((c) => c.id === key);
    setCategory(key || null);
    if (!item) return;
    setDirty(true);
    setValues((v) => ({
      ...v,
      cadri: inputCell(item.cadri),
      cadri_expiry: inputCell(item.cadri_expiry),
      residue: inputCell(item.residue),
      destination: inputCell(item.destination),
      unit: inputCell(item.unit),
      annual_limit: inputCell(item.annual_limit),
    }));
  }
  function calculate() {
    try {
      const fields = formFields(values),
        previous = previousTotal(entries, category, fields, entryMonth, entry);
      if (previous === null || typeof fields.weight !== "number" || !fields.unit)
        throw Error("Informe peso e unidade e confira o acumulado anterior.");
      const total = Math.round((previous + fields.weight) * 1e8) / 1e8;
      setValues((v) => ({
        ...v,
        annual_total: inputCell(total),
        balance:
          typeof fields.annual_limit === "number"
            ? inputCell(Math.round((fields.annual_limit - total) * 1e8) / 1e8)
            : v.balance,
      }));
      setDirty(true);
      toast.success(
        `Acumulado anterior: ${displayCell(previous)} ${fields.unit}. Confira os valores antes de salvar.`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const field = (k: FieldKey) => (
    <label
      key={k}
      className={`grid gap-1.5 text-sm ${["mtr", "residue", "destination"].includes(k) ? "sm:col-span-2" : ""}`}
    >
      <span className="font-medium">
        {FIELD_LABELS[k]}
        {["date", "generator", "residue", "destination", "weight", "unit"].includes(k) && " *"}
      </span>
      {k === "mtr" ? (
        <Textarea
          aria-label={FIELD_LABELS[k]}
          value={values[k]}
          onChange={(e) => change(k, e.target.value)}
          placeholder="Um ou mais números de MTR"
          rows={2}
        />
      ) : (
        <Input
          aria-label={FIELD_LABELS[k]}
          value={values[k]}
          onChange={(e) => change(k, e.target.value)}
          required={
            ["date", "generator", "residue", "destination", "weight"].includes(k) ||
            (k === "unit" && !entry)
          }
          inputMode={
            ["weight", "annual_total", "annual_limit", "balance"].includes(k)
              ? "decimal"
              : undefined
          }
          placeholder={
            k === "date"
              ? `Ex.: 10/12/${report.year} ou 01 a 31/12/${report.year}`
              : k === "cadri_expiry"
                ? "dd/mm/aaaa"
                : k === "unit"
                  ? "kg, ton, litro…"
                  : undefined
          }
          maxLength={2000}
        />
      )}
    </label>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{entry ? "Editar lançamento" : "Nova retirada de resíduos"}</DialogTitle>
          <DialogDescription>
            {clientName} · {report.year}. Campos do relatório mensal da planilha.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
          className="space-y-5"
        >
          <fieldset disabled={save.isPending} className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium">
                Mês do relatório
                <select
                  aria-label="Mês do lançamento"
                  className="h-10 rounded-md border bg-background px-3 font-normal"
                  value={entryMonth}
                  onChange={(e) => {
                    setMonth(Number(e.target.value));
                    setDirty(true);
                  }}
                >
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                Usar um resíduo do controle
                <select
                  aria-label="Resíduo cadastrado"
                  className="h-10 min-w-0 rounded-md border bg-background px-3 font-normal"
                  value={category ?? ""}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Preencher livremente</option>
                  {selectableCatalog(
                    report.catalog,
                    new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }),
                    entry?.catalog_key,
                  ).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.residue} — CADRI {c.cadri ?? "não informado"}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <section className="space-y-3">
              <h3 className="border-b pb-2 font-semibold text-primary">Datas e documentos</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  ["date", "generator", "cadri", "cadri_expiry", "mtr", "certificate"] as FieldKey[]
                ).map(field)}
              </div>
            </section>
            <section className="space-y-3">
              <h3 className="border-b pb-2 font-semibold text-primary">Resíduo e quantidade</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["residue", "destination", "weight", "unit"] as FieldKey[]).map(field)}
              </div>
            </section>
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                <h3 className="font-semibold text-primary">Controle anual do CADRI</h3>
                <Button type="button" size="sm" variant="outline" onClick={calculate}>
                  <Calculator className="h-4 w-4" />
                  Usar último acumulado
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Informe o limite e o saldo na mesma unidade do peso. Os três valores podem ser
                ajustados.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {(["annual_total", "annual_limit", "balance"] as FieldKey[]).map(field)}
              </div>
            </section>
            {entry?.imported_fields && (
              <details className="rounded-lg border p-3 text-sm">
                <summary className="cursor-pointer font-medium">
                  Valores importados de {entry.source_sheet}, linha {entry.source_row}
                </summary>
                <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                  {FIELD_KEYS.map((k) => (
                    <div key={k}>
                      <dt className="text-xs text-muted-foreground">{FIELD_LABELS[k]}</dt>
                      <dd className="whitespace-pre-wrap break-words">
                        {displayCell(entry.imported_fields![k])}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </fieldset>
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" disabled={save.isPending}>
              <Save className="h-4 w-4" />
              {save.isPending ? "Salvando…" : "Salvar lançamento"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
