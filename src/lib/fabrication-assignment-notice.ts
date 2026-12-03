/**
 * Why fabricators cannot be assigned yet (QA #8/#9, 2026-12-03): sending the quotation is the
 * engineer's review and approval of the design and billing.
 */
export function fabricationAssignmentNotice(blueprint?: { status?: string } | null) {
  return blueprint?.status === 'revision_requested'
    ? 'The customer requested a revision. Review & send the revised quotation, and then you can assign fabricators.'
    : 'Review & send the quotation first. Sending it approves the design and billing, and then you can assign fabricators.';
}
