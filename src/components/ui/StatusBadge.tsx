import type { ReactNode } from 'react';

/** One badge for every status in the app: small pill, soft tint, darker text, always a word. */
export type BadgeTone = 'grey' | 'blue' | 'amber' | 'green' | 'red' | 'accent';

const TONES: Record<BadgeTone, string> = {
  grey: 'bg-slate-100 text-slate-700',
  blue: 'bg-blue-50 text-blue-800',
  amber: 'bg-amber-50 text-amber-800',
  green: 'bg-emerald-50 text-emerald-800',
  red: 'bg-red-50 text-red-800',
  accent: 'bg-sky-50 text-sky-800',
};

export type StatusKey =
  | 'draft' | 'sent' | 'viewed' | 'partial' | 'paid' | 'overdue' | 'cancelled' | 'void'
  | 'accepted' | 'declined' | 'expired' | 'converted' | 'needs_review'
  | 'not_started' | 'in_progress' | 'ready_to_file' | 'filed';

const STATUSES: Record<StatusKey, { label: string; tone: BadgeTone; strike?: boolean }> = {
  draft: { label: 'Draft', tone: 'grey' },
  sent: { label: 'Sent', tone: 'blue' },
  viewed: { label: 'Viewed', tone: 'blue' },
  partial: { label: 'Partially paid', tone: 'amber' },
  paid: { label: 'Paid', tone: 'green' },
  overdue: { label: 'Overdue', tone: 'red' },
  cancelled: { label: 'Void', tone: 'grey', strike: true },
  void: { label: 'Void', tone: 'grey', strike: true },
  accepted: { label: 'Accepted', tone: 'green' },
  declined: { label: 'Declined', tone: 'red' },
  expired: { label: 'Expired', tone: 'grey' },
  converted: { label: 'Converted', tone: 'accent' },
  needs_review: { label: 'Needs review', tone: 'amber' },
  not_started: { label: 'Not started', tone: 'grey' },
  in_progress: { label: 'In progress', tone: 'blue' },
  ready_to_file: { label: 'Ready to file', tone: 'amber' },
  filed: { label: 'Filed', tone: 'green' },
};

export function statusLabel(status: StatusKey): string {
  return STATUSES[status].label;
}

export default function StatusBadge({ status, children, className = '' }: { status: StatusKey; children?: ReactNode; className?: string }) {
  const s = STATUSES[status] || STATUSES.draft;
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONES[s.tone]} ${s.strike ? 'line-through' : ''} ${className}`}>
      {children ?? s.label}
    </span>
  );
}
