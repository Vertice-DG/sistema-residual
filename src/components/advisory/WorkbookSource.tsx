import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AlertTriangle, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { AdvisoryReport } from "@/lib/advisory";
import {
  analyzeSheet,
  columnName,
  formatSheetCell,
  groupSheets,
  type RowKind,
  type Sheet,
} from "@/lib/advisory-workbook";

const ROW_CLASS: Record<RowKind, string> = {
  title: "bg-secondary/70 text-sm font-semibold text-secondary-foreground",
  header:
    "bg-[color-mix(in_oklab,var(--primary)_8%,var(--muted))] text-[11px] font-semibold uppercase tracking-wide text-accent-foreground",
  data: "transition-colors hover:bg-accent/35",
  total: "bg-muted/70 font-semibold",
  empty: "h-3",
};

export function WorkbookSource({ report }: { report: AdvisoryReport }) {
  const source = report.source_snapshot,
    [sheetName, setSheet] = useState("Resumo mensal"),
    [busy, setBusy] = useState(false),
    tabsRef = useRef<HTMLDivElement>(null);
  const sheets = useMemo(() => (source?.sheets ?? []) as Sheet[], [source]);
  const groups = useMemo(() => groupSheets(sheets), [sheets]);
  const ordered = groups.flatMap((g) => g.sheets);
  const sheet = sheets.find((s) => s.name === sheetName) ?? ordered[0];
  const layout = useMemo(() => (sheet ? analyzeSheet(sheet) : null), [sheet]);

  // No celular a barra de abas rola na horizontal: mantém a aba ativa à vista.
  useEffect(() => {
    const bar = tabsRef.current,
      tab = bar?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!bar || !tab) return;
    const left = tab.offsetLeft - bar.offsetLeft,
      right = left + tab.offsetWidth;
    if (left < bar.scrollLeft) bar.scrollLeft = left - 12;
    else if (right > bar.scrollLeft + bar.clientWidth)
      bar.scrollLeft = right - bar.clientWidth + 12;
  }, [sheet?.name]);

  async function download() {
    if (!report.original_path) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.storage
        .from("advisory-archives")
        .createSignedUrl(report.original_path, 60, {
          download: report.source_name ?? "Planilha.xlsx",
        });
      if (error) throw error;
      const a = document.createElement("a");
      a.href = data.signedUrl;
      a.rel = "noopener";
      a.click();
    } catch {
      toast.error("Não foi possível baixar a planilha original.");
    } finally {
      setBusy(false);
    }
  }

  // Setas e Home/End percorrem as abas, como numa barra de abas comum.
  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const i = ordered.findIndex((s) => s.name === sheet?.name);
    const next =
      event.key === "ArrowRight"
        ? (i + 1) % ordered.length
        : event.key === "ArrowLeft"
          ? (i - 1 + ordered.length) % ordered.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? ordered.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    setSheet(ordered[next].name);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  if (!source || !sheet || !layout)
    return (
      <p className="rounded-xl border p-6 text-sm text-muted-foreground">
        Esta assessoria foi iniciada no sistema e não possui uma planilha importada.
      </p>
    );

  const { merged, covered, rowKind, columnAlign } = layout;
  const columns = Array.from({ length: sheet.columns }, (_, i) => i + 1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Planilha original</h2>
          <p className="text-sm text-muted-foreground">
            {source.sheets.length} abas e {source.nonempty_cells.toLocaleString("pt-BR")} células
            preenchidas preservadas. O download mantém o arquivo completo.
          </p>
        </div>
        <Button variant="outline" onClick={download} disabled={busy}>
          <Download className="h-4 w-4" />
          {busy ? "Preparando…" : "Baixar Excel original"}
        </Button>
      </div>

      {!!source.issues.length && (
        <details className="group rounded-xl border border-warning/40 bg-warning/10 px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
            {source.issues.length} pontos para conferir na planilha recebida
            <span className="ml-auto text-xs font-normal text-muted-foreground group-open:hidden">
              Ver detalhes
            </span>
          </summary>
          <ul className="mt-3 space-y-2 text-sm">
            {source.issues.map((issue, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="font-semibold underline-offset-2 hover:underline"
                  onClick={() => setSheet(issue.sheet)}
                >
                  {issue.sheet} · {issue.cell}
                </button>
                : {issue.message}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="rounded-xl border bg-card">
        <div
          ref={tabsRef}
          role="tablist"
          aria-label="Abas da planilha"
          onKeyDown={onTabKey}
          className="scrollbar-thin flex items-center gap-4 overflow-x-auto border-b px-3 py-2"
        >
          {groups.map((group) => (
            <div key={group.key} className="flex shrink-0 items-center gap-1">
              <span className="mr-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {group.label}
              </span>
              {group.sheets.map((s) => {
                const active = s.name === sheet.name;
                const empty = !Object.keys(s.cells).length;
                return (
                  <button
                    key={s.name}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    title={empty ? "Aba vazia no arquivo original" : undefined}
                    onClick={() => setSheet(s.name)}
                    className={`h-8 whitespace-nowrap rounded-md px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                      active
                        ? "bg-primary font-medium text-primary-foreground shadow-sm"
                        : empty
                          ? "text-muted-foreground/70 hover:bg-muted"
                          : "text-foreground/80 hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {group.key === "months" ? s.name.slice(0, 3) : s.name}
                    {s.state !== "visible" && (
                      <span className="ml-1 text-xs opacity-70">(oculta)</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {!Object.keys(sheet.cells).length ? (
          <p className="p-6 text-sm text-muted-foreground">
            A aba “{sheet.name}” está vazia no arquivo original.
          </p>
        ) : (
          <div
            key={sheet.name}
            role="tabpanel"
            aria-label={sheet.name}
            className="kanban-scroll max-h-[70vh] overflow-auto rounded-b-xl"
          >
            <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 top-0 z-30 w-10 border-b border-r bg-muted px-2 py-1.5 text-[10px] font-medium text-muted-foreground"
                  >
                    <span className="sr-only">Linha</span>
                  </th>
                  {columns.map((c) => (
                    <th
                      key={c}
                      scope="col"
                      className="sticky top-0 z-20 min-w-24 border-b border-r bg-muted px-3 py-1.5 text-[10px] font-medium text-muted-foreground"
                    >
                      {columnName(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: sheet.rows }, (_, i) => i + 1).map((r) => {
                  const kind = rowKind[r] ?? "data";
                  return (
                    <tr key={r} className={ROW_CLASS[kind]}>
                      <th
                        scope="row"
                        className="sticky left-0 z-10 border-b border-r bg-muted px-2 text-right text-[10px] font-normal tabular-nums text-muted-foreground"
                      >
                        {r}
                      </th>
                      {columns.map((c) => {
                        const address = `${columnName(c)}${r}`;
                        if (covered.has(address)) return null;
                        const cell = sheet.cells[address];
                        const span = merged.get(address);
                        const text = formatSheetCell(cell);
                        const placeholder = text === "-" || text === "—";
                        const wide = (span?.colSpan ?? 1) > 1;
                        // Títulos mesclados sobre a planilha toda ficam à esquerda,
                        // à vista; grupos no cabeçalho (ex.: MESES) centralizam.
                        const align =
                          kind === "title"
                            ? "text-left"
                            : wide && kind === "header"
                              ? "text-center"
                              : columnAlign[c] === "right"
                                ? "text-right tabular-nums"
                                : "text-left";
                        return (
                          <td
                            key={c}
                            {...span}
                            title={address}
                            className={`max-w-72 whitespace-pre-wrap break-words border-b border-r px-3 ${
                              kind === "empty" ? "py-0" : "py-2"
                            } align-middle ${align} ${placeholder ? "text-muted-foreground" : ""}`}
                          >
                            {text}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
