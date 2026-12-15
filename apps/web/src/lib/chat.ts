import type { ChatContact, ChatSummary } from '@lk/shared';
import { formatDateTime, formatTime, istDate } from './time';

// Phase 18: texts for the Chats pages (pure, unit-tested).

/** "14:05" today, "15 Dec 2026, 14:05" on another day (India time). */
export function chatTime(iso: string, nowMs: number): string {
  return istDate(new Date(iso).getTime()) === istDate(nowMs)
    ? formatTime(iso)
    : formatDateTime(iso);
}

/** "Rahul Verma", "Website (project group)", "Priya Patel with Rahul Verma" (owner, All chats). */
export function chatTitle(chat: Pick<ChatSummary, 'kind' | 'title' | 'subtitle'>): string {
  if (chat.kind === 'PROJECT') return `${chat.title} (project group)`;
  return chat.subtitle ? `${chat.title} ${chat.subtitle}` : chat.title;
}

/** People whose name or label contains the search (case ignored). */
export function filterContacts(people: readonly ChatContact[], search: string): ChatContact[] {
  const q = search.trim().toLowerCase();
  if (!q) return [...people];
  return people.filter(
    (p) => p.name.toLowerCase().includes(q) || (p.label ?? '').toLowerCase().includes(q),
  );
}

/** "3 unread" for screen readers and the list; empty when there are none. */
export const unreadText = (n: number): string => (n > 0 ? `${n} unread` : '');
