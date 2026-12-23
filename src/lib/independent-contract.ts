import { contractDraft, contractPdf, type SignatureReceipt } from "./residual-contract";
import { contractFields, applyContractFields } from "./contract-fields";
import {
  proposalCode,
  todayIso,
  type PriceGroup,
  type Proposal,
  type WasteContent,
} from "./proposals";
import type { Customer } from "./commercial-clients";
import { table } from "./company";
import { supabase } from "@/integrations/supabase/client";
import type { PdfPreviewTarget } from "@/components/PdfPreviewDialog";
export type IndependentDetails = {
  subject: string;
  service_address: string;
  equipment: string;
  scope: string;
  payment_terms: string;
  due_days: number | null;
  term_months: number | null;
  groups: PriceGroup[];
};
export function independentDraft(customer: Customer, details: IndependentDetails) {
  // Adapter for the existing document renderer only. No proposal is created or approved.
  const content: WasteContent = {
    groups: details.groups,
    equipment: details.equipment,
    waste_summary: details.scope,
    site: "",
    rental_days: null,
    idle_fee: null,
    separate_wastes: false,
    billing: "por_servico",
    due_days: details.due_days ?? 0,
    payment_terms: details.payment_terms,
    extra_notes: "",
  };
  const source = {
    id: "",
    number: 0,
    year: Number(todayIso().slice(0, 4)),
    template: "residuos_peso",
    subject: details.subject,
    client_name: customer.legal_name || customer.name,
    client_cnpj: customer.cnpj,
    content,
  } as Proposal;
  const body = contractDraft(source, customer.address || "");
  const fields = contractFields(body).map((f) => ({
    ...f,
    value:
      f.label === "Escopo dos serviços"
        ? [details.scope, details.equipment && "Equipamentos: " + details.equipment]
            .filter(Boolean)
            .join("\n\n")
        : f.months
          ? String(details.term_months ?? 12)
          : f.value,
  }));
  return applyContractFields(body, fields).replaceAll(
    "seguem a proposta " + proposalCode(source),
    "são descritos neste contrato",
  );
}
export async function contractPreview(
  id: string,
  number: string,
  proofOnly = false,
): Promise<PdfPreviewTarget> {
  const { data, error } = await table("residual_contracts")
    .select("body,document_kind")
    .eq("proposal_id", id)
    .single();
  if (error) throw error;
  // Seguindo pela proposta: o documento que vale é a própria proposta aprovada.
  if (data.document_kind === "proposal") {
    const [{ proposalsDb, proposalCode, proposalFileName }, { buildProposalPdf }] =
      await Promise.all([import("./proposals"), import("./proposal-pdf")]);
    const proposal = await proposalsDb.get(id);
    if (!proposal) throw new Error("Proposta não encontrada.");
    const blob = await buildProposalPdf(proposal);
    return {
      title: "Proposta " + proposalCode(proposal),
      subtitle: proposal.client_name,
      fileName: proposalFileName(proposal),
      url: URL.createObjectURL(blob),
      revokeOnClose: true,
    };
  }
  if (data.document_kind === "attached" && !proofOnly) {
    const { data: file, error: e } = await table("contract_documents")
      .select("path,name")
      .eq("contract_id", id)
      .single();
    if (e) throw e;
    const signed = await supabase.storage
      .from("contract-attachments")
      .createSignedUrl(file.path, 300);
    if (signed.error) throw signed.error;
    return { title: "Contrato " + number, fileName: file.name, url: signed.data.signedUrl };
  }
  const { commercialRpc } = await import("./commercial-clients");
  const receipt = await commercialRpc<SignatureReceipt | null>("contract_signature_receipt", {
    target: id,
  });
  const blob = await contractPdf(
    number,
    proofOnly
      ? "COMPROVANTE DE ASSINATURA\n\nAssinatura eletrônica vinculada ao PDF original do contrato.\n\n" +
          data.body
      : data.body,
    receipt,
  );
  return {
    title: proofOnly ? "Comprovante de assinatura" : "Contrato " + number,
    fileName: (proofOnly ? "Comprovante " : "Contrato ") + number.replaceAll("/", "-") + ".pdf",
    url: URL.createObjectURL(blob),
    revokeOnClose: true,
  };
}
export async function prepareContractFile(file: File) {
  if (file.size === 0 || file.size > 20 * 1024 * 1024 || !file.name.toLowerCase().endsWith(".pdf"))
    throw Error("Selecione um PDF de até 20 MB.");
  const bytes = await file.arrayBuffer();
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-")
    throw Error("O arquivo selecionado não é um PDF válido.");
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return {
    bytes,
    sha256: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join(""),
  };
}
