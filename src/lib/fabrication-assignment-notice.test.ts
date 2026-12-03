import { describe, expect, it } from 'vitest';
import { fabricationAssignmentNotice } from './fabrication-assignment-notice';
import { resolveBlueprintWorkflowStatus } from './workflow-status';

describe('fabrication team assignment notice (QA #8, 2026-12-03)', () => {
  it('asks the engineer to review & send the quotation first', () => {
    expect(fabricationAssignmentNotice(null)).toBe('Review & send the quotation first. Sending it approves the design and billing, and then you can assign fabricators.');
    expect(fabricationAssignmentNotice({ status: 'uploaded' })).toContain('Review & send the quotation first.');
  });

  it('names the customer revision request', () => {
    expect(fabricationAssignmentNotice({ status: 'revision_requested' }))
      .toBe('The customer requested a revision. Review & send the revised quotation, and then you can assign fabricators.');
  });
});

describe('blueprint status after Review & Send (QA #9)', () => {
  it('is Design & Billing Approved once sent, and "Quotation Sent" only for an older unapproved one', () => {
    expect(resolveBlueprintWorkflowStatus({ status: 'approved', quotationReviewStatus: 'sent_to_customer', blueprintApproved: true, costingApproved: true }).label)
      .toBe('Design & Billing Approved');
    expect(resolveBlueprintWorkflowStatus({ status: 'uploaded', quotationReviewStatus: 'sent_to_customer', blueprintApproved: true, costingApproved: false }).label)
      .toBe('Quotation Sent');
    expect(resolveBlueprintWorkflowStatus({ status: 'revision_requested', quotationReviewStatus: 'sent_to_customer', blueprintApproved: false, costingApproved: false }).label)
      .toBe('Revision Requested');
  });
});
