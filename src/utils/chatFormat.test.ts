import {
  buildMessageListItems,
  conversationDocId,
  formatDayLabel,
  formatMessageTime,
  isOwnMessage,
  roleLabel,
} from './chatFormat';

const now = new Date(2026, 10, 30, 20, 0); // Monday, November 30, 2026, 8:00 PM

describe('formatMessageTime', () => {
  it('shows the hour and minutes with AM or PM', () => {
    expect(formatMessageTime(new Date(2026, 10, 30, 18, 10))).toBe('6:10 PM');
  });
});

describe('formatDayLabel', () => {
  it('says Today and Yesterday', () => {
    expect(formatDayLabel(new Date(2026, 10, 30, 9), now).label).toBe('Today');
    expect(formatDayLabel(new Date(2026, 10, 29, 23), now).label).toBe('Yesterday');
  });

  it('uses the weekday within a week', () => {
    expect(formatDayLabel(new Date(2026, 10, 26, 12), now)).toEqual({ label: 'Thursday', spoken: 'Thursday' });
  });

  it('uses a short date on screen and a full month when spoken', () => {
    expect(formatDayLabel(new Date(2026, 10, 7, 12), now)).toEqual({ label: 'Nov 7', spoken: 'November 7' });
  });

  it('adds the year for another year', () => {
    expect(formatDayLabel(new Date(2025, 10, 7, 12), now).label).toBe('Nov 7, 2025');
  });
});

describe('buildMessageListItems', () => {
  it('keeps messages in order and puts a day divider before each new day', () => {
    const messages = [
      { id: 'a', timeSent: new Date(2026, 10, 29, 18, 0) },
      { id: 'b', timeSent: new Date(2026, 10, 29, 18, 5) },
      { id: 'c', timeSent: new Date(2026, 10, 30, 9, 0) },
    ];
    const items = buildMessageListItems(messages, now);

    expect(items.map((item) => (item.kind === 'day' ? item.day.label : item.key))).toEqual([
      'Yesterday',
      'a',
      'b',
      'Today',
      'c',
    ]);
  });

  it('returns nothing for an empty chat', () => {
    expect(buildMessageListItems([], now)).toEqual([]);
  });
});

describe('isOwnMessage', () => {
  it('matches the auth UID', () => {
    expect(isOwnMessage('uid_abc', { uid: 'uid_abc', profileUserId: 7 })).toBe(true);
  });

  it('matches the numeric profile userId used by seeded messages', () => {
    expect(isOwnMessage(7, { uid: 'uid_abc', profileUserId: 7 })).toBe(true);
    expect(isOwnMessage('7', { uid: 'uid_abc', profileUserId: 7 })).toBe(true);
  });

  it("doesn't match someone else", () => {
    expect(isOwnMessage('8', { uid: 'uid_abc', profileUserId: 7 })).toBe(false);
    expect(isOwnMessage('uid_abc', { uid: null, profileUserId: null })).toBe(false);
  });
});

describe('roleLabel', () => {
  it('calls staff "Coach" and players "Player"', () => {
    expect(roleLabel('team-staff')).toBe('Coach');
    expect(roleLabel('super-admin')).toBe('Coach');
    expect(roleLabel('player')).toBe('Player');
    expect(roleLabel(undefined)).toBeUndefined();
  });
});

describe('conversationDocId', () => {
  it('adds the conversation_ prefix once', () => {
    expect(conversationDocId('401')).toBe('conversation_401');
    expect(conversationDocId('conversation_401')).toBe('conversation_401');
  });
});
