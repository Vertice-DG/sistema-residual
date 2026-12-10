import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { displayCell, type AdvisoryReport } from "@/lib/advisory";
const column = (n: number): string =>
  n > 26
    ? column(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26))
    : String.fromCharCode(64 + n);
const coords = (cell: string) => {
  const m = cell.match(/^([A-Z]+)(\d+)$/)!;
  return [Number(m[2]), [...m[1]].reduce((v, c) => v * 26 + c.charCodeAt(0) - 64, 0)];
};
export function WorkbookSource({ report }: { report: AdvisoryReport }) {
  const source = report.source_snapshot,
    [sheetName, setSheet] = useState("Resumo mensal"),
    [busy, setBusy] = useState(false);
  const sheet = source?.sheets.find((s) => s.name === sheetName) ?? source?.sheets[0];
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
  if (!source || !sheet)
    return (
      <p className="rounded-xl border p-6 text-sm text-muted-foreground">
        Esta assessoria foi iniciada no sistema e não possui uma planilha importada.
      </p>
    );
  const merged = new Map<string, { rowSpan: number; colSpan: number }>(),
    covered = new Set<string>();
  for (const range of sheet.merges) {
    const [start, end] = range.split(":"),
      [r, c] = coords(start),
      [lastR, lastC] = coords(end ?? start);
    merged.set(start, { rowSpan: lastR - r + 1, colSpan: lastC - c + 1 });
    for (let y = r; y <= lastR; y++)
      for (let x = c; x <= lastC; x++) if (y !== r || x !== c) covered.add(`${column(x)}${y}`);
  }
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
        <details className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 dark:bg-amber-950/20">
          <summary className="cursor-pointer text-sm font-medium">
            {source.issues.length} pontos para conferir na planilha recebida
          </summary>
          <ul className="mt-3 space-y-2 text-sm">
            {source.issues.map((issue, i) => (
              <li key={i}>
                <strong>
                  {issue.sheet} · {issue.cell}:
                </strong>{" "}
                {issue.message}
              </li>
            ))}
          </ul>
        </details>
      )}
      <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
        Aba do Excel
        <select
          aria-label="Aba do Excel"
          value={sheet.name}
          onChange={(e) => setSheet(e.target.value)}
          className="h-10 rounded-md border bg-background px-3"
        >
          {source.sheets.map((s) => (
            <option key={s.name}>{s.name}</option>
          ))}
        </select>
      </label>
      {!Object.keys(sheet.cells).length ? (
        <p className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          Esta aba está vazia no arquivo original.
        </p>
      ) : (
        <div className="max-h-[65vh] overflow-auto rounded-xl border bg-card">
          <table className="w-max min-w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-muted">
              <tr>
                <th className="border-b px-3 py-2">Linha</th>
                {Array.from({ length: sheet.columns }, (_, i) => (
                  <th key={i} className="min-w-24 border-b px-3 py-2">
                    {column(i + 1)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: sheet.rows }, (_, i) => i + 1).map((r) => (
                <tr key={r}>
                  <th className="sticky left-0 border-b bg-muted px-3 py-2 font-normal text-muted-foreground">
                    {r}
                  </th>
                  {Array.from({ length: sheet.columns }, (_, i) => i + 1).map((c) => {
                    const address = `${column(c)}${r}`;
                    if (covered.has(address)) return null;
                    const cell = sheet.cells[address];
                    return (
                      <td
                        key={c}
                        {...merged.get(address)}
                        title={address}
                        className={`max-w-72 whitespace-pre-wrap break-words border-b border-r px-3 py-2 align-middle ${typeof cell?.value === "number" ? "text-right tabular-nums" : ""}`}
                      >
                        {cell ? displayCell(cell.value) : ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
