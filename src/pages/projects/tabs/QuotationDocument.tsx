import { addDays, format } from 'date-fns';
import { costingSectionLetter, vatIncludedIn } from '@/lib/costing-groups';
import { describeDeliveryFee } from '@/lib/delivery-fee';
import { DESIGN_FEE_COSTING_LABEL } from '@/lib/design-fee-costing';
import type { Blueprint, Project } from '@/lib/types';
import { quotationBreakdown, type QuotationRow } from './QuotationCostBreakdown';

/** Same company header as the official receipt (QA #8, 2026-12-03). */
const COMPANY = {
  name: 'RMV STAINLESS STEEL FABRICATION',
  address: 'BIR Village, Novaliches, Quezon City, Metro Manila 1118',
  contact: 'Tel: 02-9506187 | Mobile: 0945 285 2974 | Email: rmvstainless@gmail.com',
};
const TERMS = 'Full payment or installment (chosen after approval)';
const DEFAULT_VALIDITY_DAYS = 30;

export interface QuotationDocumentDetails {
  client?: string;
  contactNo?: string;
  location?: string;
  project?: string;
  quoteNo?: string;
  /** When the quotation was sent (today for a preview). */
  date?: string | Date;
  /** The engineer who prepared, reviewed and approved it. */
  preparedBy?: string;
  conforme?: string;
  /** Under the customer's name, e.g. when the payment plan was chosen. */
  conformeNote?: string;
}

type Line = { no: number; label: string; quantity: number; unit: string; unitPrice: number; amount: number };
type Section = { title?: string; lines: Line[] };

const money = (value?: number) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
const peso = (value: number) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (value?: string | Date) => {
  const date = value ? new Date(value) : undefined;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
};

function personName(person?: { firstName?: string; lastName?: string } | null) {
  return person ? `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim() || undefined : undefined;
}

/** Header details of the quotation from the project and its blueprint. */
export function quotationDocumentDetails(
  project?: Pick<Project, 'title' | 'projectNumber' | 'siteAddress' | 'customerId'> | null,
  blueprint?: Pick<Blueprint, 'version' | 'quotationSentAt' | 'quotationReviewedAt' | 'createdAt' | 'uploadedBy'> | null,
  options: { itemLabel?: string; preparedBy?: string; preview?: boolean; conformeNote?: string } = {},
): QuotationDocumentDetails {
  const customer = project && typeof project.customerId === 'object' ? project.customerId : undefined;
  const title = project?.title;
  const version = blueprint?.version ?? 1;
  return {
    client: personName(customer),
    contactNo: customer?.phone,
    location: project?.siteAddress,
    project: options.itemLabel && options.itemLabel !== title ? [title, options.itemLabel].filter(Boolean).join(' — ') : title,
    quoteNo: `${project?.projectNumber || 'RMV'}-V${options.preview && blueprint ? version + 1 : version}`,
    date: options.preview ? new Date() : blueprint?.quotationSentAt ?? blueprint?.quotationReviewedAt ?? blueprint?.createdAt,
    preparedBy: options.preparedBy ?? personName(blueprint?.uploadedBy),
    conforme: personName(customer),
    conformeNote: options.conformeNote,
  };
}

/** Costing rows as numbered lines under lettered sections, then the fixed rows under OTHERS. */
function quotationSections(quotation: NonNullable<Blueprint['quotation']>) {
  const breakdown = quotationBreakdown(quotation);
  if (!breakdown) return null;
  let no = 0;
  let letter = 0;
  const line = (row: QuotationRow, label = row.label, unit = row.unit?.trim() || ''): Line => {
    const quantity = row.quantity > 0 ? row.quantity : 1;
    return { no: ++no, label, quantity, unit, unitPrice: money(row.amount) / quantity, amount: money(row.amount) };
  };
  const sections: Section[] = breakdown.groups.map((group) => ({
    title: group.name ? `${costingSectionLetter(letter++)}. ${group.name.toUpperCase()}` : undefined,
    lines: group.rows.map((row) => line(row)),
  }));
  const others: Line[] = [
    ...breakdown.designFeeRows.map((row) => line(row, DESIGN_FEE_COSTING_LABEL, row.unit?.trim() || 'lot')),
    ...(breakdown.fees > 0
      ? [line({ label: '', quantity: 1, amount: breakdown.fees }, quotation.deliveryFee ? describeDeliveryFee(quotation.deliveryFee) : 'Other fees', quotation.deliveryFee ? 'trip' : 'lot')]
      : []),
  ];
  if (others.length) sections.push({ title: `${costingSectionLetter(letter)}. OTHERS`, lines: others });
  return { sections, breakdown };
}

/**
 * The customer-facing quotation, laid out like the "Quotation" sheet of the RMV costing workbook
 * (QA #8, 2026-12-03). Read-only; prices are VAT-inclusive, so VAT is shown as included.
 */
export function QuotationDocument({ quotation, details, isDark }: {
  quotation?: Blueprint['quotation'];
  details: QuotationDocumentDetails;
  isDark: boolean;
}) {
  if (!quotation) return null;
  const built = quotationSections(quotation);
  const muted = isDark ? 'text-slate-400' : 'text-[#6e6e73]';
  const strong = isDark ? 'text-slate-50' : 'text-[#1d1d1f]';
  const border = isDark ? 'border-slate-700/70' : 'border-[#d2d2d7]';
  const date = day(details.date);
  const validUntil = date ? addDays(date, quotation.validityDays || DEFAULT_VALIDITY_DAYS) : undefined;
  const scope = [details.project, quotation.estimatedDuration ? `Estimated completion: ${quotation.estimatedDuration}` : undefined]
    .filter(Boolean).join(' · ');
  const field = (label: string, value?: string) => (
    <div className="flex gap-2">
      <dt className={`w-24 shrink-0 ${muted}`}>{label}</dt>
      <dd className={`min-w-0 break-words font-medium ${strong}`}>{value || '—'}</dd>
    </div>
  );
  const total = (label: string, value: string, className = '') => (
    <p className={`flex items-center justify-between gap-4 ${className}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </p>
  );

  return (
    <article
      aria-label="Quotation"
      className={`space-y-4 rounded-xl border p-4 text-sm sm:p-5 ${border} ${isDark ? 'bg-slate-950/45 text-slate-300' : 'bg-white/80 text-[#3a3a3e]'}`}
    >
      <header className={`border-b pb-3 text-center ${border}`}>
        <p className={`text-base font-bold tracking-wide ${strong}`}>{COMPANY.name}</p>
        <p className={`text-xs ${muted}`}>{COMPANY.address}</p>
        <p className={`text-xs ${muted}`}>{COMPANY.contact}</p>
        <h4 className={`mt-2 text-lg font-bold tracking-[0.3em] ${strong}`}>QUOTATION</h4>
      </header>

      <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        <div className="space-y-1.5">
          {field('Client:', details.client)}
          {field('Project:', details.project)}
          {field('Location:', details.location)}
          {field('Contact No.:', details.contactNo)}
        </div>
        <div className="space-y-1.5">
          {field('Quote No.:', details.quoteNo)}
          {field('Date:', date ? format(date, 'MMM d, yyyy') : undefined)}
          {field('Valid until:', validUntil ? format(validUntil, 'MMM d, yyyy') : undefined)}
          {field('Terms:', TERMS)}
        </div>
      </dl>

      <p><span className={muted}>Scope: </span><span className={`font-medium ${strong}`}>{scope || '—'}</span></p>

      {built ? (
        <>
          <div className={`overflow-x-auto rounded-lg border ${border}`}>
            <table className="w-full min-w-[560px] text-left text-sm">
              <caption className="sr-only">Quotation items</caption>
              <thead className={isDark ? 'bg-slate-800/60 text-slate-100' : 'bg-[#f0f0f5] text-[#1d1d1f]'}>
                <tr>
                  <th scope="col" className="w-12 px-3 py-2 font-medium">No.</th>
                  <th scope="col" className="px-3 py-2 font-medium">Description</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Qty</th>
                  <th scope="col" className="px-3 py-2 font-medium">Unit</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Unit Price</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              {built.sections.map((section, index) => (
                <tbody key={index} className={`divide-y border-t ${isDark ? 'divide-slate-800 border-slate-700/70' : 'divide-[#e8e8ed] border-[#d2d2d7]'}`}>
                  {section.title && (
                    <tr className={isDark ? 'bg-slate-900/70' : 'bg-[#f5f5f7]'}>
                      <th scope="rowgroup" colSpan={6} className={`px-3 py-2 text-xs font-semibold uppercase tracking-wider ${strong}`}>{section.title}</th>
                    </tr>
                  )}
                  {section.lines.map((item) => (
                    <tr key={item.no}>
                      <td className={`px-3 py-2 align-top tabular-nums ${muted}`}>{item.no}</td>
                      <td className="min-w-0 break-words px-3 py-2 [overflow-wrap:anywhere]">{item.label}</td>
                      <td className="px-3 py-2 text-right align-top tabular-nums">{item.quantity}</td>
                      <td className="px-3 py-2 align-top">{item.unit || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{peso(item.unitPrice)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{peso(item.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>

          <section aria-label="Quotation totals" className="ml-auto w-full space-y-1.5 sm:max-w-xs">
            {total('Subtotal', peso(built.breakdown.subtotal))}
            {built.breakdown.discount > 0 && total('Discount', `-${peso(built.breakdown.discount)}`)}
            {total('VAT 12% (included)', peso(vatIncludedIn(built.breakdown.grandTotal)))}
            <div className={`border-t pt-2 ${border}`}>
              {total('TOTAL', peso(built.breakdown.grandTotal), `text-base font-bold ${strong}`)}
              <p className={`text-right text-xs ${muted}`}>VAT inclusive</p>
            </div>
          </section>
        </>
      ) : (
        <p className={muted}>An itemized breakdown was not provided for this quotation.</p>
      )}

      <footer className={`grid gap-4 border-t pt-3 sm:grid-cols-2 ${border}`}>
        <div>
          <p className={`text-xs ${muted}`}>Prepared, reviewed &amp; approved by:</p>
          <p className={`mt-1 font-semibold ${strong}`}>{details.preparedBy || '—'}</p>
          <p className={`text-xs ${muted}`}>Engineer / Estimator{date ? ` · ${format(date, 'MMM d, yyyy')}` : ''}</p>
        </div>
        <div>
          <p className={`text-xs ${muted}`}>Conforme:</p>
          <p className={`mt-1 font-semibold ${strong}`}>{details.conforme || '—'}</p>
          <p className={`text-xs ${muted}`}>{details.conformeNote || 'Client'}</p>
        </div>
      </footer>
    </article>
  );
}
