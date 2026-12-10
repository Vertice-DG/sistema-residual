import { Textarea } from "@/components/ui/textarea";
export function PriceNoteField({
  value,
  onChange,
}: {
  value?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      Observação sobre os preços
      <Textarea
        value={value ?? ""}
        rows={2}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Opcional. Aparece abaixo dos valores no PDF."
      />
    </label>
  );
}
