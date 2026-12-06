import type { Role } from '@/types';

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function daysBetween(earlier: Date, later: Date) {
  return Math.round((startOfDay(later) - startOfDay(earlier)) / DAY_MS);
}

// "6:10 PM", shown under or beside each message
export function formatMessageTime(date: Date): string {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export type DayLabel = { label: string; spoken: string };

// Date pill between days: "Today", "Yesterday", "Thursday" within a week, otherwise "Nov 7"
// ("Nov 7, 2025" in another year). `spoken` never uses abbreviations.
export function formatDayLabel(date: Date, now: Date = new Date()): DayLabel {
  const daysAgo = daysBetween(date, now);
  if (daysAgo <= 0) return { label: 'Today', spoken: 'Today' };
  if (daysAgo === 1) return { label: 'Yesterday', spoken: 'Yesterday' };
  if (daysAgo < 7) {
    const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
    return { label: weekday, spoken: weekday };
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  const year = sameYear ? {} : { year: 'numeric' as const };
  return {
    label: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...year }),
    spoken: date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...year }),
  };
}

export type MessageListItem<T> =
  | { kind: 'day'; key: string; day: DayLabel }
  | { kind: 'message'; key: string; message: T };

// Messages oldest first, with a day divider before the first message of each day.
export function buildMessageListItems<T extends { id: string; timeSent: Date }>(
  messages: T[],
  now: Date = new Date(),
): MessageListItem<T>[] {
  const items: MessageListItem<T>[] = [];
  let lastDay: number | undefined;
  for (const message of messages) {
    const day = startOfDay(message.timeSent);
    if (day !== lastDay) {
      items.push({ kind: 'day', key: `day-${day}`, day: formatDayLabel(message.timeSent, now) });
      lastDay = day;
    }
    items.push({ kind: 'message', key: message.id, message });
  }
  return items;
}

// New messages store the Firebase Auth UID as senderId; older seeded messages store the
// numeric profile userId. Either one means the message is the current user's.
export function isOwnMessage(
  senderId: string | number | undefined,
  currentUser: { uid?: string | null; profileUserId?: string | number | null },
): boolean {
  if (senderId === undefined || senderId === null) return false;
  const id = String(senderId);
  return (
    (!!currentUser.uid && id === currentUser.uid) ||
    (currentUser.profileUserId !== undefined && currentUser.profileUserId !== null && id === String(currentUser.profileUserId))
  );
}

// Label for the role tag and member lists (Figma 7300: "Coach").
export function roleLabel(role: Role | undefined): string | undefined {
  switch (role) {
    case 'super-admin':
    case 'team-staff':
      return 'Coach';
    case 'global-admin':
      return 'Admin';
    case 'player':
      return 'Player';
    case 'contact':
      return 'Parent or guardian';
    default:
      return undefined;
  }
}

export function isStaffRole(role: Role | undefined): boolean {
  return role === 'super-admin' || role === 'team-staff' || role === 'global-admin';
}

// messageService takes the Firestore doc ID ( ex"conversation_401")
// the chat list and routes using the bare ID ("401").
export function conversationDocId(id: string): string {
  return id.startsWith('conversation_') ? id : `conversation_${id}`;
}
