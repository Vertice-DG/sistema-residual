export type ExpenseFields = {
  description: string;
  counterparty: string;
  value: string;
  due_on: string;
};
export type SupplierNote = ExpenseFields & {
  id: string;
  kind: string;
  name: string;
  content: string;
  created_at: string;
};
export function readBoletoText(text: string): Partial<ExpenseFields> {
  const iso = text.match(/vencimento\s*[:\s]*(\d{2})\/(\d{2})\/(\d{4})/i);
  const value = text.match(
    /(?:valor\s+(?:do\s+documento|cobrado|a\s+pagar)|valor\s+total\s+da\s+nota)\s*[:\s]*(?:R\$\s*)?([\d.]+,\d{2})\b/i,
  );
  const supplier = text
    .match(/(?:benefici[aá]rio|prestador|fornecedor)\s*:\s*([^\n]{2,120})/i)?.[1]
    ?.trim();
  return {
    value: value?.[1] ?? "",
    due_on: iso ? `${iso[3]}-${iso[2]}-${iso[1]}` : "",
    counterparty: supplier ?? "",
  };
}
export async function extractExpense(file: File): Promise<Partial<ExpenseFields>> {
  if (file.size > 8 * 1024 * 1024 || !file.size) throw Error("Selecione um arquivo de até 8 MB.");
  if (/\.xml$/i.test(file.name)) {
    const doc = new DOMParser().parseFromString(await file.text(), "application/xml");
    if (doc.querySelector("parsererror")) throw Error("XML inválido.");
    const str = (selector: string) => doc.querySelector(selector)?.textContent?.trim() || "";
    const number = str("ide > nNF");
    const installments = doc.querySelectorAll("cobr > dup");
    return {
      description: number ? "Nota fiscal " + number : "",
      counterparty: str("emit > xNome"),
      value: str("ICMSTot > vNF").replace(".", ","),
      due_on: installments.length === 1 ? str("dup > dVenc") : "",
    };
  }
  if (/\.pdf$/i.test(file.name)) {
    const { cardPdfLines } = await import("./card-import-pdf");
    return readBoletoText((await cardPdfLines(await file.arrayBuffer())).join("\n"));
  }
  return {};
}
