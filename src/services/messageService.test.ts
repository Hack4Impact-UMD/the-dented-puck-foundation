import { FirebaseError } from 'firebase/app';
import { getDoc, getDocs, onSnapshot, runTransaction } from 'firebase/firestore';
import { auth } from '@/firebase';
import { getTeamsUserIds, isUserInTeam } from '@/services/teamService';
import { updateConversationMessageNotification } from '@/services/notificationService';
import {
  deleteMessage,
  editMessage,
  getMessageError,
  getMessages,
  sendMessage,
  subscribeToLatestMessage,
  subscribeToMessages,
} from './messageService';

jest.mock('@/firebase', () => ({ db: {}, auth: { currentUser: { uid: 'user_1' } } }));
jest.mock('@/services/teamService', () => ({
  getTeamsUserIds: jest.fn(),
  isUserInTeam: jest.fn(),
}));
jest.mock('@/services/notificationService', () => ({
  updateConversationMessageNotification: jest.fn(),
}));

const mockTransaction = {
  get: jest.fn(),
  set: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
};

jest.mock('firebase/firestore', () => ({
  collection: jest.fn((_db, ...path: string[]) => path.join('/')),
  // doc(collection) makes a new message id; doc(db, ...path) points at an existing doc
  doc: jest.fn((parent, ...path: string[]) =>
    path.length === 0 ? { id: 'msg_1', path: `${parent}/msg_1` } : { path: path.join('/') },
  ),
  getDoc: jest.fn(),
  serverTimestamp: jest.fn(() => 'server-time'),
  query: jest.fn((collectionPath, ...constraints) => ({ collectionPath, constraints })),
  limit: jest.fn((count) => `limit ${count}`),
  orderBy: jest.fn((field, direction) => `orderBy ${field} ${direction}`),
  getDocs: jest.fn(),
  onSnapshot: jest.fn(),
  runTransaction: jest.fn((_db, update) => update(mockTransaction)),
}));

const sentAt = new Date(2026, 10, 16, 19, 5);

function fakeMessageDoc(id: string, text: string) {
  return {
    id,
    data: jest.fn(() => ({ text, senderId: 'user_1', timeSent: { toDate: () => sentAt } })),
  };
}

const messagesQuery = {
  collectionPath: 'Conversations/401/messages',
  constraints: ['orderBy timeSent asc'],
};

describe('sendMessage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (auth as { currentUser: { uid: string } | null }).currentUser = { uid: 'user_1' };
    (getDoc as jest.Mock).mockReset();
    (getDoc as jest.Mock)
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          teamId: 'team_1',
          participantIds: ['user_1', 'user_2'],
        }),
      })
      .mockResolvedValue({
      exists: () => true,
      data: () => ({ timeSent: { toDate: () => sentAt } }),
    });
    (isUserInTeam as jest.Mock).mockResolvedValue(true);
    (getTeamsUserIds as jest.Mock).mockResolvedValue([
      'user_1',
      'user_2',
      'team_nonparticipant',
    ]);
  });

  it('stores the message with its sender, conversation, type and send time', async () => {
    await sendMessage('401', 'See you at practice');

    expect(isUserInTeam).toHaveBeenCalledWith('user_1', 'team_1');
    expect(mockTransaction.set).toHaveBeenCalledWith(
      { id: 'msg_1', path: 'Conversations/401/messages/msg_1' },
      {
        conversationId: '401',
        senderId: 'user_1',
        text: 'See you at practice',
        type: 'text',
        timeSent: 'server-time',
      },
    );
    expect(runTransaction).toHaveBeenCalledTimes(1);
  });

  it('updates the conversation latest-message fields in the same transaction', async () => {
    await sendMessage('401', 'See you at practice');

    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(mockTransaction.update).toHaveBeenCalledWith(
      { path: 'Conversations/401' },
      {
        lastMessageAt: 'server-time',
        lastMessageSenderId: 'user_1',
        lastMessageText: 'See you at practice',
      },
    );
  });

  it('updates notifications only for conversation participants after sending', async () => {
    await sendMessage('401', 'See you at practice');

    expect(getTeamsUserIds).not.toHaveBeenCalled();
    expect(updateConversationMessageNotification).toHaveBeenCalledTimes(2);
    expect(updateConversationMessageNotification).toHaveBeenNthCalledWith(
      1,
      'user_1',
      '401',
      'team_1',
      'user_1',
      'See you at practice',
      sentAt,
    );
    expect(updateConversationMessageNotification).toHaveBeenNthCalledWith(
      2,
      'user_2',
      '401',
      'team_1',
      'user_1',
      'See you at practice',
      sentAt,
    );
    expect(updateConversationMessageNotification).not.toHaveBeenCalledWith(
     'team_nonparticipant',
     expect.anything(),
     expect.anything(),
     expect.anything(),
     expect.anything(),
     expect.anything(),
     expect.anything(),
    );
  });

  it('rejects without writing when no one is signed in', async () => {
    (auth as { currentUser: { uid: string } | null }).currentUser = null;

    await expect(sendMessage('401', 'Hi')).rejects.toThrow('You need to be signed in.');
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('rejects without writing when the sender is not an active team member', async () => {
    (isUserInTeam as jest.Mock).mockResolvedValue(false);

    await expect(sendMessage('401', 'Hi')).rejects.toThrow(
      'User user_1 is not an active member of team team_1.',
    );
    expect(runTransaction).not.toHaveBeenCalled();
  });
});

describe('getMessages', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reads the conversation\'s messages oldest first with ids and Dates', async () => {
    const firstDoc = fakeMessageDoc('msg_1', 'Practice Thursday');
    (getDocs as jest.Mock).mockResolvedValue({ docs: [firstDoc, fakeMessageDoc('msg_2', 'Got it')] });

    await expect(getMessages('401')).resolves.toEqual([
      { id: 'msg_1', text: 'Practice Thursday', senderId: 'user_1', timeSent: sentAt },
      { id: 'msg_2', text: 'Got it', senderId: 'user_1', timeSent: sentAt },
    ]);
    expect(getDocs).toHaveBeenCalledWith(messagesQuery);
    expect(firstDoc.data).toHaveBeenCalledWith({ serverTimestamps: 'estimate' });
  });
});

describe('subscribeToMessages', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sends the ordered messages to the callback on every snapshot and returns unsubscribe', () => {
    const unsubscribe = jest.fn();
    (onSnapshot as jest.Mock).mockReturnValue(unsubscribe);
    const onMessages = jest.fn();

    expect(subscribeToMessages('401', onMessages, jest.fn())).toBe(unsubscribe);
    expect(onSnapshot).toHaveBeenCalledWith(messagesQuery, expect.any(Function), expect.any(Function));

    const onNext = (onSnapshot as jest.Mock).mock.calls[0][1];
    onNext({ docs: [fakeMessageDoc('msg_1', 'Practice Thursday')] });
    expect(onMessages).toHaveBeenLastCalledWith([
      { id: 'msg_1', text: 'Practice Thursday', senderId: 'user_1', timeSent: sentAt },
    ]);
  });

  it('passes listener errors to onError', () => {
    const onError = jest.fn();
    subscribeToMessages('401', jest.fn(), onError);

    const error = { code: 'permission-denied' };
    (onSnapshot as jest.Mock).mock.calls[0][2](error);
    expect(onError).toHaveBeenCalledWith(error);
  });
});

describe('subscribeToLatestMessage', () => {
  beforeEach(() => jest.clearAllMocks());

  it('subscribes to the newest message only and returns its updates', () => {
    const unsubscribe = jest.fn();
    const onLatestMessage = jest.fn();
    (onSnapshot as jest.Mock).mockReturnValue(unsubscribe);

    expect(
      subscribeToLatestMessage('401', onLatestMessage, jest.fn()),
    ).toBe(unsubscribe);

    const [latestQuery, onNext] = (onSnapshot as jest.Mock).mock.calls[0];
    expect(latestQuery).toEqual({
      collectionPath: 'Conversations/401/messages',
      constraints: ['orderBy timeSent desc', 'limit 1'],
    });
    onNext({ docs: [fakeMessageDoc('msg_2', 'Latest')] });
    expect(onLatestMessage).toHaveBeenCalledWith({
      id: 'msg_2',
      text: 'Latest',
      senderId: 'user_1',
      timeSent: sentAt,
    });
  });
});

const messageRef = { path: 'Conversations/401/messages/msg_1' };
const conversationRef = { path: 'Conversations/401' };

const latestMessageTime = { seconds: 123 };

// Each operation reads the message, its conversation, and the latest-message query.
function storedDocs(senderId: string, latestMessageIds: string[]) {
  const latestMessages = latestMessageIds.map((id) => ({
    id,
    ref: { path: `Conversations/401/messages/${id}` },
    data: () => ({
      senderId: id === 'msg_1' ? senderId : 'user_2',
      text: id === 'msg_1' ? 'Practice Thursday' : 'Next message',
      timeSent: latestMessageTime,
    }),
  }));
  mockTransaction.get
    .mockResolvedValueOnce({
      exists: () => true,
      id: 'msg_1',
      data: () => ({
        senderId,
        text: 'Practice Thursday',
        timeSent: latestMessageTime,
      }),
    })
    .mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ teamId: 'team_1' }),
    });
  mockTransaction.get.mockImplementation(async (reference: { path: string }) => {
    const id = reference.path.split('/').pop() ?? '';
    const message = latestMessages.find((candidate) => candidate.id === id);
    return {
      exists: () => message !== undefined,
      id,
      data: message?.data,
    };
  });

  (getDocs as jest.Mock).mockResolvedValueOnce({ docs: latestMessages });
}

function resetTransaction() {
  jest.clearAllMocks();
  // a rejected transaction never reads the conversation, so clear its leftover queued value too
  mockTransaction.get.mockReset();
  (getDocs as jest.Mock).mockReset();
  (auth as { currentUser: { uid: string } | null }).currentUser = { uid: 'user_1' };
  (isUserInTeam as jest.Mock).mockResolvedValue(true);
}

describe('editMessage', () => {
  beforeEach(resetTransaction);

  it('saves the new text with an edited time and updates the preview of the newest message', async () => {
    storedDocs('user_1', ['msg_1']);
    await editMessage('401', 'msg_1', 'Practice Friday');

    expect(isUserInTeam).toHaveBeenCalledWith('user_1', 'team_1', mockTransaction);
    expect(mockTransaction.update).toHaveBeenCalledWith(messageRef, {
      text: 'Practice Friday',
      editedAt: 'server-time',
    });
    expect(mockTransaction.update).toHaveBeenCalledWith(conversationRef, {
      lastMessageText: 'Practice Friday',
    });
  });

  it('leaves the preview alone when an older message is edited', async () => {
    storedDocs('user_1', ['msg_2']);
    await editMessage('401', 'msg_1', 'Practice Friday');

    expect(mockTransaction.update).toHaveBeenCalledTimes(1);
    expect(mockTransaction.update).toHaveBeenCalledWith(messageRef, expect.anything());
  });

  it('rejects without writing when the message belongs to someone else', async () => {
    storedDocs('user_2', ['msg_1']);

    await expect(editMessage('401', 'msg_1', 'Practice Friday')).rejects.toThrow(
      'You can only edit your own messages.',
    );
    expect(mockTransaction.update).not.toHaveBeenCalled();
  });

  it('rejects when the message does not exist', async () => {
    mockTransaction.get.mockResolvedValueOnce({ exists: () => false });

    await expect(editMessage('401', 'missing', 'Practice Friday')).rejects.toThrow(
      'Message missing does not exist in conversation 401.',
    );
    expect(mockTransaction.update).not.toHaveBeenCalled();
  });

  it('rejects when the sender is not an active member of the conversation team', async () => {
    storedDocs('user_1', ['msg_1']);
    (isUserInTeam as jest.Mock).mockResolvedValue(false);

    await expect(editMessage('401', 'msg_1', 'Practice Friday')).rejects.toThrow(
      'User user_1 is not an active member of team team_1.',
    );
    expect(mockTransaction.update).not.toHaveBeenCalled();
  });
});

describe('deleteMessage', () => {
  beforeEach(resetTransaction);

  it('deletes the message and updates the preview to the next newest message', async () => {
    storedDocs('user_1', ['msg_1', 'msg_2']);
    await deleteMessage('401', 'msg_1');

    expect(mockTransaction.delete).toHaveBeenCalledWith(messageRef);
    expect(mockTransaction.update).toHaveBeenCalledWith(conversationRef, {
      lastMessageAt: latestMessageTime,
      lastMessageSenderId: 'user_2',
      lastMessageText: 'Next message',
    });
  });

  it('leaves the preview alone when an older message is deleted', async () => {
    storedDocs('user_1', ['msg_2', 'msg_1']);
    await deleteMessage('401', 'msg_1');

    expect(mockTransaction.update).not.toHaveBeenCalled();
    expect(mockTransaction.delete).toHaveBeenCalledWith(messageRef);
  });

  it('rejects without writing when the message belongs to someone else', async () => {
    storedDocs('user_2', ['msg_1']);

    await expect(deleteMessage('401', 'msg_1')).rejects.toThrow(
      'You can only delete your own messages.',
    );
    expect(mockTransaction.update).not.toHaveBeenCalled();
    expect(mockTransaction.delete).not.toHaveBeenCalled();
  });

  it('clears the latest-message fields when deleting the only message', async () => {
    storedDocs('user_1', ['msg_1']);
    await deleteMessage('401', 'msg_1');

    expect(mockTransaction.update).toHaveBeenCalledWith(conversationRef, {
      lastMessageAt: null,
      lastMessageSenderId: null,
      lastMessageText: null,
    });
  });

  it('rejects when the message does not exist', async () => {
    mockTransaction.get.mockResolvedValueOnce({ exists: () => false });

    await expect(deleteMessage('401', 'missing')).rejects.toThrow(
      'Message missing does not exist in conversation 401.',
    );
    expect(mockTransaction.delete).not.toHaveBeenCalled();
  });

  it('rejects when the sender is not an active member of the conversation team', async () => {
    storedDocs('user_1', ['msg_1']);
    (isUserInTeam as jest.Mock).mockResolvedValue(false);

    await expect(deleteMessage('401', 'msg_1')).rejects.toThrow(
      'User user_1 is not an active member of team team_1.',
    );
    expect(mockTransaction.delete).not.toHaveBeenCalled();
  });
});

describe('getMessageError', () => {
  it('explains when Firestore rules block the action', () => {
    expect(getMessageError(new FirebaseError('permission-denied', 'Missing permissions'))).toBe(
      "You don't have permission to do that in this chat.",
    );
  });

  it('explains when there is no connection', () => {
    expect(getMessageError(new FirebaseError('unavailable', 'Client is offline'))).toBe(
      'No internet connection. Check your connection and try again.',
    );
  });

  it('keeps the message from our own checks', () => {
    expect(getMessageError(new Error('You can only edit your own messages.'))).toBe(
      'You can only edit your own messages.',
    );
  });

  it('falls back to a general message for other Firestore errors', () => {
    expect(getMessageError(new FirebaseError('internal', 'Internal error'))).toBe(
      'Something went wrong. Please try again.',
    );
  });
});
