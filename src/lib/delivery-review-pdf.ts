import { jsPDF } from "jspdf";
import { BRAND_GREEN, LETTERHEAD, finishLetterheadPages } from "./letterhead";
import { deliveryAddress, type DeliveryReview } from "./delivery-review";
import { deliveryMap } from "./delivery-proof";
import { proposalCode, shortDate } from "./proposals";
import type { RevenueSource } from "./contract-receipts";

export const deliveryDateTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
export function deliveryPdf(source: RevenueSource, state: DeliveryReview) {
  const plan = state.plan;
  if (!plan) throw new Error("Preencha os dados da entrega.");
  const doc = new jsPDF({ compress: true });
  let y = LETTERHEAD.contentTop;
  const room = (height: number) => {
    if (y + height > LETTERHEAD.contentBottom) {
      doc.addPage();
      y = LETTERHEAD.contentTop;
    }
  };
  const title = (value: string) => {
    room(16);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(BRAND_GREEN);
    doc.text(value, 19, y + 4);
    y += 16;
  };
  const field = (label: string, value: string) => {
    room(18);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(BRAND_GREEN);
    doc.text(label, 19, y);
    y += 6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor("#202d24");
    for (const line of doc.splitTextToSize(value, 171)) {
      room(5);
      doc.text(line, 19, y);
      y += 5;
    }
    y += 5;
  };
  title("Ficha de entrega de equipamentos");
  field("CLIENTE", source.client_name);
  field("CONTRATO E PROPOSTA", [source.contract_number, proposalCode(source)].join("  |  "));
  field("ENDEREÇO AGENDADO", deliveryAddress(plan));
  field(
    "ENTREGA PREVISTA",
    shortDate(plan.date) + (plan.time ? " às " + plan.time : " · horário livre"),
  );
  field("EQUIPAMENTO", plan.equipment);
  if (state.received) {
    field(
      "RECEBIDO POR",
      state.received.name + " · " + deliveryDateTime(state.received.at) + " (Brasília)",
    );
    room(29);
    doc.addImage(state.received.signature, "PNG", 19, y, 85, 21);
    y += 27;
  } else field("RECEBIMENTO", "Aguardando confirmação do recebimento.");
  if (state.photo) {
    doc.addPage();
    y = LETTERHEAD.contentTop;
    const p = state.photo;
    title("Registro fotográfico da entrega");
    field("DATA E HORA DO REGISTRO", deliveryDateTime(p.capturedAt) + " (Brasília)");
    field(
      "ENDEREÇO DO REGISTRO",
      p.address
        ? p.address + (p.addressSource === "google" ? " · Google Maps" : " · informado no local")
        : "Endereço pendente de conferência",
    );
    field(
      "LOCALIZAÇÃO",
      p.lat.toFixed(6) +
        ", " +
        p.lng.toFixed(6) +
        " · precisão estimada de " +
        Math.round(p.accuracy) +
        " m",
    );
    doc.setTextColor(BRAND_GREEN);
    doc.textWithLink("Abrir ponto no Google Maps", 19, y, { url: deliveryMap(p.lat, p.lng) });
    y += 7;
    room(62);
    const img = doc.getImageProperties(p.image);
    const scale = Math.min(
      172 / img.width,
      Math.min(110, LETTERHEAD.contentBottom - y) / img.height,
    );
    doc.addImage(p.image, "JPEG", 19, y, img.width * scale, img.height * scale);
  }
  finishLetterheadPages(doc, "Ficha de entrega · " + source.contract_number, {
    left: 19,
    right: 191,
    color: "#52705b",
  });
  return doc.output("blob");
}
