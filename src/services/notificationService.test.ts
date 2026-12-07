import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { createNotification } from './notificationService';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));
jest.mock('@/firebase', () => ({ db: {} }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(() => 'notifications-collection'),
  collectionGroup: jest.fn(),
  doc: jest.fn(() => ({ id: 'generated-notification-id' })),
  getDocs: jest.fn(),
  query: jest.fn(),
  serverTimestamp: jest.fn(() => 'server-time'),
  setDoc: jest.fn(),
  where: jest.fn(),
}));
jest.mock('@/services/eventService', () => ({
  getEvent: jest.fn(),
  getEventsForTeamIds: jest.fn(),
  getTeamByTeamId: jest.fn(),
}));

describe('createNotification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates a notification with its generated document ID and supplied fields', async () => {
    await expect(
      createNotification(
        'user-1',
        'message',
        'New message',
        'A teammate sent you a message.',
        'conversation-1',
        'team-1',
        3,
      ),
    ).resolves.toBe('generated-notification-id');

    expect(collection).toHaveBeenCalledWith({}, 'Notifications');
    expect(doc).toHaveBeenCalledWith('notifications-collection');
    expect(setDoc).toHaveBeenCalledWith(
      { id: 'generated-notification-id' },
      {
        notificationId: 'generated-notification-id',
        userId: 'user-1',
        type: 'message',
        title: 'New message',
        body: 'A teammate sent you a message.',
        relatedId: 'conversation-1',
        teamId: 'team-1',
        unreadCount: 3,
        read: false,
        createdAt: 'server-time',
        updatedAt: 'server-time',
        readAt: null,
      },
    );
    expect(serverTimestamp).toHaveBeenCalledTimes(1);
  });

  it('omits optional fields that are not supplied', async () => {
    await createNotification('user-1', 'system', 'Notice', 'A system notice.');

    const data = (setDoc as jest.Mock).mock.calls[0][1];
    expect(data).not.toHaveProperty('relatedId');
    expect(data).not.toHaveProperty('teamId');
    expect(data).not.toHaveProperty('unreadCount');
  });
});
