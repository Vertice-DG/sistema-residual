import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Leaf, Save, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { advisoryRpc } from "@/hooks/use-advisory";
import { MONTHS, type AdvisoryEntry, type AdvisoryReport } from "@/lib/advisory";
import {
  deriveReports,
  quantityLabel,
  reportNumber,
  settingsFor,
  TREATMENTS,
  type Classification,
} from "@/lib/advisory-derived-reports";

const selectStyle = "h-10 w-full rounded-md border bg-background px-3 text-sm";
export function DerivedReports({
  report,
  clientName,
  entries,
}: {
  report: AdvisoryReport;
  clientName: string;
  entries: AdvisoryEntry[];
}) {
  const [settings, setSettings] = useState(() => settingsFor(report, clientName, entries));
  const [revision, setRevision] = useState(report.settings_revision ?? 0);
  const [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false);
  const [model, setModel] = useState<"inventory" | "sustainability">("inventory");
  const [period, setPeriod] = useState({
    from: 1,
    to: Math.max(1, ...entries.filter((e) => !e.deleted_at).map((e) => e.month)),
  });
  const [category, setCategory] = useState(settings.classifications[0]?.key ?? "");
  const qc = useQueryClient();
  useEffect(() => {
    if (dirty || (report.settings_revision ?? 0) < revision) return;
    setSettings(settingsFor(report, clientName, entries));
    setRevision(report.settings_revision ?? 0);
  }, [report, entries, clientName, dirty, revision]);
  const data = deriveReports(report, entries, settings, period);
  const current = settings.classifications.find((c) => c.key === category);
  const save = useMutation({
    mutationFn: () =>
      advisoryRpc<number>("save_advisory_report_settings", {
        target: report.id,
        expected_revision: revision,
        settings,
      }),
    onSuccess: async (next) => {
      setRevision(next);
      setDirty(false);
      await qc.invalidateQueries({ queryKey: ["advisory-report"] });
      toast.success("Dados dos relatórios salvos.");
    },
    onError: (e) => toast.error(e.message),
  });
  const changeClassification = (field: keyof Classification, value: string) => {
    setDirty(true);
    setSettings((s) => ({
      ...s,
      classifications: s.classifications.map((c) =>
        c.key === category ? { ...c, [field]: value } : c,
      ),
    }));
  };
  const download = async () => {
    setBusy(true);
    try {
      const { table } = await import("@/lib/company");
      const currentReport = await table("advisory_reports")
        .select("*")
        .eq("id", report.id)
        .single();
      if (currentReport.error) throw Error(currentReport.error.message);
      if (currentReport.data.settings_revision !== revision) {
        await qc.invalidateQueries({ queryKey: ["advisory-report"] });
        throw Error(
          "As classificações mudaram em outra tela. Confira os dados atualizados antes de baixar.",
        );
      }
      // Reconsulta os lançamentos antes de exportar, incluindo edições de outras telas.
      const refreshed = await qc.fetchQuery({
        queryKey: ["advisory-export", report.id],
        staleTime: 0,
        queryFn: async () => {
          const { table } = await import("@/lib/company");
          const all: AdvisoryEntry[] = [];
          for (let start = 0; ; start += 500) {
            const { data, error } = await table("advisory_entries")
              .select("*")
              .eq("report_id", report.id)
              .order("month")
              .order("position")
              .order("id")
              .range(start, start + 499);
            if (error) throw Error(error.message);
            all.push(...data);
            if (data.length < 500) return all;
          }
        },
      });
      const { exportAdvisoryModel } = await import("@/lib/advisory-report-export");
      await exportAdvisoryModel(model, report, refreshed, settings, period);
      toast.success("Relatório gerado com os lançamentos atuais.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o relatório.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-5" aria-label="Relatórios gerados da assessoria">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Relatórios da assessoria</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Inventário e sustentabilidade a partir das retiradas preenchidas.
          </p>
        </div>
        <Button onClick={download} disabled={busy || dirty || !data.entries.length}>
          <Download className="h-4 w-4" />
          {busy ? "Gerando…" : "Baixar Excel"}
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            [
              "inventory",
              "Inventário de resíduos",
              "Resíduos, CADRIs, quantidades e destinação.",
              FileSpreadsheet,
            ],
            [
              "sustainability",
              "Relatório de sustentabilidade",
              "Quantidades agrupadas pela forma de destinação.",
              Leaf,
            ],
          ] as const
        ).map(([key, title, description, Icon]) => (
          <button
            key={key}
            aria-pressed={model === key}
            onClick={() => setModel(key)}
            className={`flex items-start gap-3 rounded-xl border p-4 text-left ${model === key ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "bg-card hover:bg-muted/30"}`}
          >
            <Icon className="mt-1 h-5 w-5 shrink-0 text-primary" />
            <span>
              <strong className="block text-sm">{title}</strong>
              <span className="mt-1 block text-xs text-muted-foreground">{description}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="min-w-36 flex-1 text-xs font-medium">
          De
          <select
            aria-label="Mês inicial do relatório"
            className={`${selectStyle} mt-1`}
            value={period.from}
            onChange={(e) =>
              setPeriod((p) => ({ from: +e.target.value, to: Math.max(p.to, +e.target.value) }))
            }
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-36 flex-1 text-xs font-medium">
          Até
          <select
            aria-label="Mês final do relatório"
            className={`${selectStyle} mt-1`}
            value={period.to}
            onChange={(e) =>
              setPeriod((p) => ({ from: Math.min(p.from, +e.target.value), to: +e.target.value }))
            }
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <p className="pb-2 text-sm text-muted-foreground">
          {report.year} · {data.entries.length} lançamentos
        </p>
      </div>
      <details className="rounded-xl border bg-card p-4">
        <summary className="cursor-pointer text-sm font-semibold">
          <SlidersHorizontal className="mr-2 inline h-4 w-4" />
          Dados da empresa e classificações
        </summary>
        <p className="mt-3 text-xs text-muted-foreground">
          Estes dados completam os modelos. Pesos, CADRIs e retiradas continuam vindo dos
          lançamentos.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["company", "Razão social"],
              ["address", "Endereço"],
              ["city", "Município"],
              ["cetesb", "Cadastro na CETESB"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="text-xs font-medium">
              {label}
              <Input
                className="mt-1"
                disabled={save.isPending}
                value={settings[key]}
                maxLength={2500}
                onChange={(e) => {
                  setDirty(true);
                  setSettings((s) => ({ ...s, [key]: e.target.value }));
                }}
              />
            </label>
          ))}
        </div>
        <div className="mt-5 border-t pt-4">
          <label className="block text-xs font-medium">
            Resíduo e CADRI
            <select
              aria-label="Classificação do resíduo"
              disabled={save.isPending}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={`${selectStyle} mt-1`}
            >
              {settings.classifications.map((c) => (
                <option key={c.key} value={c.key}>
                  {report.catalog.find((x) => x.id === c.key)?.residue ?? c.description} · CADRI{" "}
                  {report.catalog.find((x) => x.id === c.key)?.cadri ?? "—"}
                </option>
              ))}
            </select>
          </label>
          {current && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs font-medium sm:col-span-2 lg:col-span-3">
                Descrição / origem do resíduo
                <textarea
                  className="mt-1 min-h-20 w-full rounded-md border bg-background p-3 text-sm"
                  disabled={save.isPending}
                  value={current.description}
                  maxLength={2500}
                  onChange={(e) => changeClassification("description", e.target.value)}
                />
              </label>
              {(
                [
                  ["waste_code", "Código de resíduo"],
                  ["waste_class", "Classe"],
                  ["physical_state", "Estado físico"],
                  ["destination_code", "Código de destino"],
                  ["packaging", "Acondicionamento"],
                ] as const
              ).map(([key, label]) => (
                <label className="text-xs font-medium" key={key}>
                  {label}
                  <Input
                    className="mt-1"
                    disabled={save.isPending}
                    value={current[key]}
                    maxLength={2500}
                    onChange={(e) => changeClassification(key, e.target.value)}
                  />
                </label>
              ))}
              <label className="text-xs font-medium">
                Destinação na sustentabilidade
                <select
                  className={`${selectStyle} mt-1`}
                  disabled={save.isPending}
                  value={current.treatment}
                  onChange={(e) => changeClassification("treatment", e.target.value)}
                >
                  <option value="">Selecionar</option>
                  {TREATMENTS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
          {dirty && <p className="text-xs text-amber-800">Salve as alterações antes de baixar.</p>}
          <Button disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
            <Save className="h-4 w-4" />
            {save.isPending ? "Salvando…" : "Salvar dados dos relatórios"}
          </Button>
        </div>
      </details>
      {(data.issues.length > 0 || data.missingMonths.length > 0) && (
        <details className="rounded-xl border border-amber-200 bg-amber-50/60 p-4" open>
          <summary className="cursor-pointer text-sm font-semibold text-amber-950">
            Conferência dos dados
          </summary>
          <p className="mt-2 text-xs text-amber-950">
            Os dados originais foram preservados. Os pontos abaixo também acompanham o Excel na aba
            Conferência.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-950">
            {data.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
            {data.missingMonths.length > 0 && (
              <li>
                Sem lançamentos em {data.missingMonths.map((m) => MONTHS[m - 1]).join(", ")}.
                Ausência de registro não significa ausência de retirada.
              </li>
            )}
          </ul>
        </details>
      )}
      <div className="overflow-hidden rounded-xl border bg-card">
        <header className="border-b px-4 py-4 sm:px-5">
          <h3 className="font-semibold">
            {model === "inventory" ? "Inventário de resíduos" : "Relatório de sustentabilidade"}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {settings.company} · {MONTHS[period.from - 1]} a {MONTHS[period.to - 1]} de{" "}
            {report.year}
          </p>
          <p className="mt-2 text-xs text-muted-foreground sm:hidden">
            Deslize a tabela para os lados para ver todas as colunas.
          </p>
        </header>
        {!data.rows.length ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            Nenhum lançamento no período selecionado.
          </p>
        ) : (
          <div className="overflow-auto">
            <table
              className={`w-full text-sm ${model === "inventory" ? "min-w-[1200px]" : "min-w-[650px]"}`}
            >
              <thead className="bg-primary/5 text-xs text-primary">
                <tr>
                  {(model === "inventory"
                    ? [
                        "Resíduo / origem",
                        "Código",
                        "CADRI",
                        "Validade",
                        "Classe",
                        "Estado",
                        "Máxima aprovada",
                        "Transferida",
                        "Cód. destino",
                        "Destinação",
                        "Acondicionamento",
                      ]
                    : [
                        "Descrição / origem do resíduo",
                        "Classe",
                        "Quantidade enviada",
                        "Local de destinação",
                      ]
                  ).map((h) => (
                    <th key={h} className="px-3 py-3 text-left">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {model === "inventory"
                  ? data.rows.map((r) => (
                      <tr className="border-t align-top" key={r.key}>
                        {[
                          r.description,
                          r.classification.waste_code,
                          r.cadri,
                          r.expiry,
                          r.classification.waste_class,
                          r.classification.physical_state,
                          r.annualLimit,
                          quantityLabel(r),
                          r.classification.destination_code,
                          r.destination,
                          r.classification.packaging,
                        ].map((value, i) => (
                          <td key={i} className={`px-3 py-3 ${i === 0 ? "min-w-64" : ""}`}>
                            {value || "Não informado"}
                          </td>
                        ))}
                      </tr>
                    ))
                  : data.sustainability.flatMap((g) => [
                      <tr key={g.treatment} className="border-t bg-primary/5">
                        <th colSpan={4} className="px-3 py-2 text-left text-sm text-primary">
                          {g.treatment}
                        </th>
                      </tr>,
                      ...g.rows.map((r) => (
                        <tr key={`${g.treatment}:${r.key}`} className="border-t">
                          <td className="px-3 py-3">{r.description}</td>
                          <td className="px-3 py-3">
                            {r.classification.waste_class || "Não informada"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                            {quantityLabel(r)}
                          </td>
                          <td className="px-3 py-3">{r.destination}</td>
                        </tr>
                      )),
                      <tr key={`${g.treatment}:total`} className="border-t font-medium">
                        <td className="px-3 py-2" colSpan={2}>
                          {g.incomplete ? "Subtotal com unidade conhecida" : "Total"}
                        </td>
                        <td className="px-3 py-2 tabular-nums">{reportNumber(g.tonnes)} t</td>
                        <td />
                      </tr>,
                    ])}
              </tbody>
            </table>
          </div>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-3 text-sm">
          <span>
            {data.incomplete
              ? "Total parcial em toneladas (há quantidade sem unidade)"
              : "Total das retiradas em toneladas"}
          </span>
          <strong className="tabular-nums">{reportNumber(data.tonnes)} t</strong>
        </footer>
      </div>
    </section>
  );
}
