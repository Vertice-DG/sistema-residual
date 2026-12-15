import { useLayoutEffect, useRef } from "react";
import { FilePenLine, RotateCcw, SlidersHorizontal } from "lucide-react";
import logo from "@/assets/residual-logo-transparent.png";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { RESIDUAL, longDate, money, proposalCode, type ProposalFields } from "@/lib/proposals";
import {
  editProposalText,
  numberedProposalDocument,
  proposalClosing,
  resetProposalText,
  type ProposalText,
} from "@/lib/proposal-document";

type Props = {
  proposal: ProposalFields;
  onChange: (value: ProposalFields) => void;
  onEditValues: () => void;
  disabled?: boolean;
};

function TextPassage({
  text,
  label,
  heading,
  disabled,
  onChange,
  onReset,
}: {
  text: ProposalText;
  label: string;
  heading?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
  onReset: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    const resize = () => {
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight + 2}px`;
    };
    resize();
    const parent = field.parentElement!;
    const observer = new ResizeObserver(resize);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [text.value]);
  return (
    <div className="group min-w-0" data-text-id={text.id}>
      <div className="mb-1 flex min-h-6 items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <label htmlFor={`proposal-text-${text.id}`} className="font-medium">
          {label}
        </label>
        {text.customized && (
          <span className="flex items-center gap-2">
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
              Personalizado
            </span>
            {!disabled && (
              <button
                type="button"
                onClick={onReset}
                className="inline-flex min-h-7 items-center gap-1 rounded px-1 hover:bg-muted focus-visible:outline focus-visible:outline-primary"
                title="Restaurar somente este trecho"
                aria-label={`Restaurar ${label}`}
              >
                <RotateCcw className="size-3" />
                Restaurar
              </button>
            )}
          </span>
        )}
      </div>
      <Textarea
        ref={ref}
        id={`proposal-text-${text.id}`}
        aria-label={label}
        rows={1}
        disabled={disabled}
        value={text.value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={heading ? 300 : text.id === "closing.acceptance" ? 1000 : 16000}
        placeholder="Sem texto. Este trecho não aparece no PDF."
        className={`min-h-10 resize-none overflow-hidden rounded-lg border-transparent bg-transparent px-2 py-2 shadow-none hover:border-border focus-visible:border-primary disabled:opacity-100 ${heading ? "text-base font-semibold text-primary" : "text-sm leading-7"}`}
      />
    </div>
  );
}

export function ProposalTextEditor({ proposal, onChange, onEditValues, disabled }: Props) {
  const document = numberedProposalDocument(proposal);
  const closing = proposalClosing(proposal);
  const field = (text: ProposalText, label: string, heading = false) => (
    <TextPassage
      text={text}
      label={label}
      heading={heading}
      disabled={disabled}
      onChange={(value) => onChange(editProposalText(proposal, text, value))}
      onReset={() => onChange(resetProposalText(proposal, text.id))}
    />
  );
  let currentSection = "Apresentação";
  return (
    <section className="min-w-0" aria-label="Texto completo da proposta">
      <div className="mb-4 rounded-xl border bg-primary/5 p-4">
        <div className="flex items-center gap-2 font-semibold">
          <FilePenLine className="size-4 text-primary" />
          Texto desta proposta
        </div>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Clique nos textos para editar. As alterações valem somente para esta proposta e saem no
          PDF. Apague um trecho para não incluí-lo.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Ajuste valores, prazos e dados do cliente em “Dados e valores”. Nas listas, cada linha
          vira um tópico.
        </p>
      </div>
      <article className="min-w-0 rounded-xl border bg-white p-4 text-slate-800 shadow-sm sm:p-8">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4 border-b border-emerald-100 pb-5">
          <img
            src={logo}
            alt="Residual Assessoria em Meio Ambiente"
            className="h-16 w-auto object-contain"
          />
          <div className="text-right">
            <p className="font-semibold text-primary">Proposta {proposalCode(proposal)}</p>
            <p className="text-xs text-muted-foreground">
              {[proposal.issue_city, longDate(proposal.issued_on)].filter(Boolean).join(", ")}
            </p>
          </div>
        </header>
        <div className="mb-6 rounded-lg bg-emerald-50/60 p-4 text-sm">
          <p className="font-semibold">{proposal.client_name || "Cliente a definir"}</p>
          <p className="mt-1 break-words text-muted-foreground">
            {[
              proposal.client_cnpj,
              proposal.client_city,
              proposal.client_contact,
              proposal.client_phone,
              proposal.client_email,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <Button
            type="button"
            variant="link"
            className="mt-1 h-auto px-0 text-xs"
            onClick={onEditValues}
          >
            Editar dados do cliente
          </Button>
        </div>
        <label
          className="text-xs font-medium text-muted-foreground"
          htmlFor="proposal-document-subject"
        >
          Assunto
        </label>
        <Textarea
          id="proposal-document-subject"
          rows={2}
          value={proposal.subject}
          onChange={(e) => onChange({ ...proposal, subject: e.target.value })}
          className="mb-5 mt-1 border-transparent bg-transparent text-lg font-semibold text-primary shadow-none hover:border-border"
          disabled={disabled}
        />
        {field(closing.greeting, "Saudação")}
        <div className="mt-3 space-y-4">
          {document.map((block, index) => {
            if (block.kind === "heading") currentSection = block.text.original;
            if (block.kind === "table")
              return (
                <div key={block.id} className="overflow-hidden rounded-xl border">
                  <div className="bg-primary/5 p-3">
                    {block.title && field(block.title, "Título da tabela", true)}
                    <Button type="button" variant="ghost" size="sm" onClick={onEditValues}>
                      <SlidersHorizontal className="size-3.5" />
                      Editar valores e itens
                    </Button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px] text-sm">
                      <thead className="bg-primary text-primary-foreground">
                        <tr>
                          {block.columns.map((col, i) => (
                            <th
                              key={i}
                              className="px-3 py-2 text-left text-xs font-medium"
                              style={{ width: `${col.w * 100}%` }}
                            >
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {block.rows.map((row, r) => (
                          <tr key={r} className="border-b last:border-0 even:bg-muted/30">
                            {row.map((cell, c) => (
                              <td key={c} className="px-3 py-3 align-top">
                                {cell || "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            if (block.kind === "investment")
              return (
                <div key="investment" className="rounded-xl bg-primary/5 p-4">
                  <p className="text-xs text-muted-foreground">Investimento mensal</p>
                  <p className="mt-1 text-xl font-semibold">
                    {block.value == null ? "A combinar" : money(block.value)}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="link"
                    className="px-0"
                    onClick={onEditValues}
                  >
                    Editar valor
                  </Button>
                </div>
              );
            const heading = block.kind === "heading" || block.kind === "subheading";
            const label = heading
              ? `Título: ${block.text.original}`
              : block.text.id === "waste.commercial.introduction"
                ? "Descrição das condições comerciais"
                : block.text.id === "waste.introduction"
                  ? "Apresentação da proposta"
                  : `${currentSection} — ${block.kind === "bullets" ? "tópicos" : "texto"} ${index + 1}`;
            return (
              <div
                key={block.text.id}
                className={block.kind === "heading" ? "mt-6 border-t border-emerald-100 pt-4" : ""}
              >
                <div className="flex items-start gap-2">
                  {heading && block.number && (
                    <span className="pt-9 text-sm font-bold text-primary">{block.number}</span>
                  )}
                  <div className="min-w-0 flex-1">{field(block.text, label, heading)}</div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-6 space-y-4 border-t pt-5">
          {field(closing.thanks, "Encerramento")}
          {field(closing.regards, "Despedida")}
          <div className="grid grid-cols-2 gap-6 py-8 text-xs">
            {RESIDUAL.signers.map((s) => (
              <div key={s.name} className="border-t pt-2">
                <p className="font-semibold">{s.name}</p>
                <p className="text-muted-foreground">{s.role}</p>
              </div>
            ))}
          </div>
          <div className="rounded-lg border p-3">
            <h3 className="mb-2 text-sm font-semibold text-primary">Aceite do cliente</h3>
            {field(closing.acceptance, "Texto do aceite")}
            <p className="mt-4 text-xs text-muted-foreground">Nome · Cargo · Data · Assinatura</p>
          </div>
        </div>
      </article>
    </section>
  );
}
