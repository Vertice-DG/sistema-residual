import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { extractExpense, type ExpenseFields } from "@/lib/expense-document";
import { saveSupplierNote, supplierNotes, supplierFile, type NoteInfo } from "@/lib/receipt-store";

export function ExpenseImport({
  label,
  onFile,
}: {
  label: string;
  onFile: (file: File, fields: Partial<ExpenseFields>) => void;
}) {
  const [reading, setReading] = useState(false);
  return (
    <label className="block space-y-1 text-sm font-medium">
      {label}
      <Input
        type="file"
        accept=".pdf,.xml,.jpg,.jpeg,.png"
        disabled={reading}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (!f.size || f.size > 8 * 1024 * 1024) {
            toast.error("Selecione um arquivo de até 8 MB.");
            return;
          }
          setReading(true);
          let fields: Partial<ExpenseFields> = {};
          try {
            fields = await extractExpense(f);
          } catch {
            toast.info("Confira os campos manualmente. O arquivo pode ser anexado.");
          } finally {
            setReading(false);
          }
          onFile(f, fields);
        }}
      />
      {reading && "Lendo documento…"}
    </label>
  );
}
export function SupplierNotes({
  scope,
  onBill,
}: {
  scope: string;
  onBill: (n: NoteInfo, f: File) => void;
}) {
  const list = useQuery({
    queryKey: ["supplier-notes", scope],
    queryFn: () => supplierNotes(scope),
  });
  const [kind, setKind] = useState("Compra"),
    [file, setFile] = useState<File | null>(null);
  const empty = { description: "", counterparty: "", value: "", due_on: "" };
  const [fields, setFields] = useState<ExpenseFields>(empty);
  const save = useMutation({
    mutationFn: async () => {
      if (!file || !fields.description.trim() || !fields.counterparty.trim())
        throw Error("Informe a nota e o fornecedor.");
      const data = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(",")[1]);
        r.onerror = () => rej(r.error);
        r.readAsDataURL(file);
      });
      await saveSupplierNote(scope, {
        ...fields,
        id: crypto.randomUUID(),
        kind,
        name: file.name,
        content: data,
        created_at: new Date().toISOString(),
      });
    },
    onSuccess: async () => {
      setFile(null);
      setFields(empty);
      await list.refetch();
      toast.success("Nota recebida cadastrada.");
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-semibold">
        Notas recebidas de compras e serviços
      </summary>
      <div className="mt-3 space-y-3">
        <ExpenseImport
          label="Importar nota recebida"
          onFile={(f, d) => {
            setFile(f);
            setFields({ ...empty, ...d, description: d.description || f.name });
          }}
        />
        {file && (
          <div className="grid gap-2 sm:grid-cols-2">
            <label>
              Tipo
              <select
                className="block h-10 w-full rounded-md border"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option>Compra</option>
                <option>Serviço</option>
              </select>
            </label>
            {(["description", "counterparty", "value", "due_on"] as const).map((k, i) => (
              <label key={k}>
                {
                  [
                    "Identificação da nota",
                    "Fornecedor",
                    "Valor da nota",
                    "Vencimento, se informado",
                  ][i]
                }
                <Input
                  type={k === "due_on" ? "date" : "text"}
                  value={fields[k]}
                  onChange={(e) => setFields({ ...fields, [k]: e.target.value })}
                />
              </label>
            ))}
            <Button
              disabled={save.isPending || !fields.counterparty.trim() || !fields.description.trim()}
              onClick={() => save.mutate()}
            >
              Salvar nota recebida
            </Button>
          </div>
        )}
        {list.error && <p role="alert">{list.error.message}</p>}
        {list.data?.map((n) => (
          <div
            key={n.id}
            className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm"
          >
            <span>
              {n.counterparty} · {n.description} · {n.kind}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                supplierFile(scope, n.id)
                  .then((f) => onBill(n, f))
                  .catch((e) => toast.error(e.message))
              }
            >
              Lançar boleto desta nota
            </Button>
          </div>
        ))}
      </div>
    </details>
  );
}
