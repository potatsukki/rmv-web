import { describe, expect, it } from 'vitest';

import { VisitReportStatus } from './constants';
import {
  appointmentClosedWithoutReport,
  displayVisitReportStatus,
  groupSubmittedState,
  isDisplayedStatusFilter,
  matchesVisitReportStatusFilter,
  normalizeVisitReportStatusFilter,
  visitReportStatusBadge,
} from './visit-report-filters';

describe('normalizeVisitReportStatusFilter', () => {
  it('routes the retired pending filter to draft', () => {
    expect(normalizeVisitReportStatusFilter('pending')).toBe(VisitReportStatus.DRAFT);
  });

  it('routes old Returned links to Draft, which now lists returned reports', () => {
    expect(normalizeVisitReportStatusFilter(VisitReportStatus.RETURNED)).toBe(VisitReportStatus.DRAFT);
  });

  it('routes old Submitted links to Completed and preserves the default', () => {
    expect(normalizeVisitReportStatusFilter(VisitReportStatus.SUBMITTED)).toBe(VisitReportStatus.COMPLETED);
    expect(normalizeVisitReportStatusFilter(null)).toBe('');
  });
});

describe('matchesVisitReportStatusFilter', () => {
  it('lists draft and returned reports under Draft, filtered on the loaded reports', () => {
    expect(isDisplayedStatusFilter(VisitReportStatus.DRAFT)).toBe(true);
    expect(matchesVisitReportStatusFilter({ status: 'draft' }, 'draft')).toBe(true);
    expect(matchesVisitReportStatusFilter({ status: 'returned' }, 'draft')).toBe(true);
    expect(matchesVisitReportStatusFilter({ status: 'submitted' }, 'draft')).toBe(false);
  });

  // User decision 2026-11-27: drafts that can never be submitted are not pending work.
  it('leaves drafts of appointments that ended without a report out of Draft', () => {
    const closed = [
      { _id: 'a1', status: 'completed', attendanceStatus: 'customer_declined' },
      { _id: 'a2', status: 'completed', attendanceStatus: 'no_show' },
      { _id: 'a3', status: 'no_show' },
      { _id: 'a4', status: 'cancelled' },
    ];
    for (const appointmentId of closed) {
      expect(appointmentClosedWithoutReport(appointmentId)).toBe(true);
      expect(matchesVisitReportStatusFilter({ status: 'draft', appointmentId }, 'draft')).toBe(false);
    }
    // Still to happen, under way, or a normal finished visit: the draft is pending work.
    for (const appointmentId of [
      { _id: 'b1', status: 'confirmed', attendanceStatus: 'scheduled' },
      { _id: 'b2', status: 'in_progress', attendanceStatus: 'in_progress' },
      'b3',
    ]) {
      expect(appointmentClosedWithoutReport(appointmentId)).toBe(false);
      expect(matchesVisitReportStatusFilter({ status: 'draft', appointmentId }, 'draft')).toBe(true);
    }
  });

  it('keeps the other chips on the displayed status', () => {
    const finished = { _id: 'a1', status: 'completed' };
    expect(matchesVisitReportStatusFilter({ status: 'submitted', appointmentId: finished }, 'completed')).toBe(true);
    expect(matchesVisitReportStatusFilter({ status: 'submitted', appointmentId: finished }, 'submitted')).toBe(false);
    expect(matchesVisitReportStatusFilter({ status: 'returned' }, 'completed')).toBe(false);
  });
});

describe('displayVisitReportStatus', () => {
  it('shows a submitted report as Completed once its appointment is finished', () => {
    expect(displayVisitReportStatus({ status: 'submitted', appointmentId: { _id: 'a1', status: 'completed' } })).toBe('completed');
    expect(displayVisitReportStatus({ status: 'submitted', appointmentId: { _id: 'a1', status: 'ready_for_ocular' } })).toBe('completed');
  });

  it('shows Completed even when the appointment is open or not loaded', () => {
    expect(displayVisitReportStatus({ status: 'submitted', appointmentId: { _id: 'a1', status: 'in_progress' } })).toBe('completed');
    expect(displayVisitReportStatus({ status: 'submitted', appointmentId: 'a1' })).toBe('completed');
  });

  it('never changes drafts or returned reports', () => {
    expect(displayVisitReportStatus({ status: 'draft', appointmentId: { _id: 'a1', status: 'completed' } })).toBe('draft');
    expect(displayVisitReportStatus({ status: 'returned', appointmentId: { _id: 'a1', status: 'completed' } })).toBe('returned');
  });
});

describe('visitReportStatusBadge (same report on every staff page)', () => {
  // One finished ocular report, as two pages receive it.
  const fromVisitReportsList = {
    _id: 'r1', status: 'submitted',
    appointmentId: { _id: 'a1', date: '2026-11-16', slotCode: '09:00', type: 'ocular', status: 'completed' },
  };
  const fromProjectDetail = { _id: 'r1', status: 'submitted', appointmentId: { _id: 'a1', status: 'completed' } };

  it('reads Completed in the Visit Reports list and on the project page', () => {
    expect(visitReportStatusBadge(fromVisitReportsList)).toEqual({ status: 'completed', label: 'Completed' });
    expect(visitReportStatusBadge(fromProjectDetail)).toEqual({ status: 'completed', label: 'Completed' });
  });

  it('reads Completed for a stored completed report even without its appointment', () => {
    expect(visitReportStatusBadge({ status: 'completed', appointmentId: 'a1' })).toEqual({ status: 'completed', label: 'Completed' });
    expect(visitReportStatusBadge({ status: 'completed' })).toEqual({ status: 'completed', label: 'Completed' });
  });

  it('labels the other statuses in title case, never the raw value', () => {
    expect(visitReportStatusBadge({ status: 'submitted', appointmentId: 'a1' }).label).toBe('Completed');
    expect(visitReportStatusBadge({ status: 'returned' }).label).toBe('Returned');
    expect(visitReportStatusBadge({ status: 'draft' }).label).toBe('Draft');
  });
});

describe('groupSubmittedState', () => {
  it('uses the latest submission time of the submitted reports', () => {
    expect(groupSubmittedState([
      { status: 'submitted', submittedAt: '2026-11-16T03:00:00.000Z' },
      { status: 'completed', submittedAt: '2026-11-16T05:00:00.000Z' },
    ])).toEqual({ kind: 'submitted', at: '2026-11-16T05:00:00.000Z' });
  });

  it('says Not recorded for a submitted report from before submission times were saved', () => {
    expect(groupSubmittedState([{ status: 'submitted' }])).toEqual({ kind: 'not_recorded' });
    expect(groupSubmittedState([{ status: 'completed', submittedAt: '' }])).toEqual({ kind: 'not_recorded' });
  });

  it('ignores a time left on a draft or returned report', () => {
    expect(groupSubmittedState([{ status: 'draft', submittedAt: '2026-11-10T02:00:00.000Z' }])).toEqual({ kind: 'not_submitted' });
    expect(groupSubmittedState([
      { status: 'returned', submittedAt: '2026-11-10T02:00:00.000Z' },
      { status: 'completed' },
    ])).toEqual({ kind: 'not_recorded' });
  });

  it('never falls back to createdAt or updatedAt', () => {
    const report = { status: 'submitted', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' };
    expect(groupSubmittedState([report])).toEqual({ kind: 'not_recorded' });
  });
});
