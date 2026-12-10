import { supabase } from "@/integrations/supabase/client";
export type ContractSuggestions = {
  billing?: {
    mode: "fixed" | "measured" | null;
    frequency: "once" | "monthly" | null;
    amount: number | null;
    first_due: string | null;
    method: "Boleto" | "Transferência" | null;
  };
  number: string | null;
  client_name: string | null;
  cnpj: string | null;
  subject: string | null;
  equipment: string | null;
  scope: string | null;
  payment_terms: string | null;
  due_days: number | null;
  term_months: number | null;
  starts_on: string | null;
  ends_on: string | null;
  address: string | null;
  prices: { description: string; price: number; unit: string; minimum: string | null }[];
  notes: string[];
  evidence: { field: string; quote: string }[];
};
export async function readExternalContract(file: File) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Entre no sistema para ler o contrato.");
  const body = new FormData();
  body.append("file", file);
  const endpoint = import.meta.env.DEV
    ? "https://residual.app.br/api/contracts/read"
    : "/api/contracts/read";
  const r = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + session.access_token,
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    },
    body,
    signal: AbortSignal.timeout(150000),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data?.suggestions)
    throw Error(
      data?.error || "Não foi possível ler o contrato. Você pode preencher os campos manualmente.",
    );
  return data as { suggestions: ContractSuggestions; text: string };
}
