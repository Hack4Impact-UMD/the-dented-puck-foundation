import {
  arrayUnion,
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  createNotification,
  updateConversationMessageNotification,
} from './notificationService';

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
  doc: jest.fn(),
  getDocs: jest.fn(),
  query: jest.fn(),
  arrayUnion: jest.fn((...values: string[]) => ({ operation: 'arrayUnion', values })),
  runTransaction: jest.fn(),
  serverTimestamp: jest.fn(() => 'server-time'),
  updateDoc: jest.fn(),
  where: jest.fn(),
}));
jest.mock('@/services/eventService', () => ({
  getEvent: jest.fn(),
  getEventsForTeamIds: jest.fn(),
  getTeamByTeamId: jest.fn(),
}));

type MockTransaction = {
  get: jest.Mock;
  set: jest.Mock;
  update: jest.Mock;
};

function createMockTransaction(userExists = true): MockTransaction {
  const transaction: MockTransaction = {
    get: jest.fn().mockResolvedValue({ exists: () => userExists }),
    set: jest.fn(),
    update: jest.fn(),
  };
  (runTransaction as jest.Mock).mockImplementation(
    (_db: unknown, callback: (transaction: MockTransaction) => Promise<void>) =>
      callback(transaction),
  );
  return transaction;
}

describe('createNotification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (doc as jest.Mock).mockImplementation((parent: unknown, ...path: string[]) =>
      path.length === 0
        ? { id: 'generated-notification-id' }
        : { id: path.at(-1), path: path.join('/') },
    );
  });

  it('creates a notification with its generated document ID and supplied fields', async () => {
    const transaction = createMockTransaction();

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
    const userRef = { id: 'user-1', path: 'Users/user-1' };
    expect(transaction.get).toHaveBeenCalledWith(userRef);
    expect(transaction.set).toHaveBeenCalledWith(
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
    expect(arrayUnion).toHaveBeenCalledWith('generated-notification-id');
    expect(transaction.update).toHaveBeenCalledWith(userRef, {
      notifications: {
        operation: 'arrayUnion',
        values: ['generated-notification-id'],
      },
    });
    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(serverTimestamp).toHaveBeenCalledTimes(1);
  });

  it('omits optional fields that are not supplied', async () => {
    const transaction = createMockTransaction();

    await createNotification('user-1', 'system', 'Notice', 'A system notice.');

    const data = transaction.set.mock.calls[0][1];
    expect(data).not.toHaveProperty('relatedId');
    expect(data).not.toHaveProperty('teamId');
    expect(data).not.toHaveProperty('unreadCount');
  });

  it('does not create the notification if its user document does not exist', async () => {
    const transaction = createMockTransaction(false);

    await expect(
      createNotification('missing-user', 'system', 'Notice', 'A system notice.'),
    ).rejects.toThrow('User missing-user does not exist.');

    expect(transaction.set).not.toHaveBeenCalled();
    expect(transaction.update).not.toHaveBeenCalled();
  });

  it('updates only the message fields on an existing conversation notification', async () => {
    const notificationRef = { id: 'existing-notification' };
    (getDocs as jest.Mock).mockResolvedValue({
      docs: [
        {
          ref: notificationRef,
          data: () => ({ userId: 'user-1', type: 'message' }),
        },
      ],
    });
    const timeSent = new Date('2026-12-06T21:15:00.000Z');

    await updateConversationMessageNotification(
      'user-1',
      'conversation-1',
      'team-1',
      'sender-1',
      'Hello team',
      timeSent,
    );

    expect(updateDoc).toHaveBeenCalledWith(notificationRef, {
      title: 'New message received in conversation conversation-1',
      body: `sender-1 sent the message Hello team to conversation conversation-1 at ${timeSent.toISOString()}`,
      read: false,
      updatedAt: 'server-time',
    });
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('creates a message notification with the conversation fields when none exists', async () => {
    const transaction = createMockTransaction();
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });
    const timeSent = new Date('2026-12-06T21:15:00.000Z');

    await updateConversationMessageNotification(
      'user-1',
      'conversation-1',
      'team-1',
      'sender-1',
      'Hello team',
      timeSent,
    );

    expect(transaction.set).toHaveBeenCalledWith(
      { id: 'generated-notification-id' },
      expect.objectContaining({
        userId: 'user-1',
        type: 'message',
        title: 'New message received in conversation conversation-1',
        body: `sender-1 sent the message Hello team to conversation conversation-1 at ${timeSent.toISOString()}`,
        relatedId: 'conversation-1',
        teamId: 'team-1',
        unreadCount: 1,
        read: false,
        updatedAt: 'server-time',
      }),
    );
    expect(updateDoc).not.toHaveBeenCalled();
  });
});
