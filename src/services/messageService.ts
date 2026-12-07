import { FirebaseError } from 'firebase/app';
import {
  collection,
  doc,
  type DocumentSnapshot,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  type FirestoreError,
  type QueryDocumentSnapshot,
  type Transaction,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '@/firebase';
import { updateConversationMessageNotification } from '@/services/notificationService';
import { isUserInTeam } from '@/services/teamService';
import { MessageWithId } from '@/types';

function currentUserId() {
  if (!auth.currentUser) throw new Error('You need to be signed in.');
  return auth.currentUser.uid;
}

// Messages live in a subcollection so loading the chat list doesn't pull every message
function messagesCollection(conversationId: string) {
  return collection(db, 'Conversations', conversationId, 'messages');
}

// oldest first, so the newest message is at the bottom of the chat
function messagesQuery(conversationId: string) {
  return query(messagesCollection(conversationId), orderBy('timeSent', 'asc'));
}

function toMessage(snapshot: QueryDocumentSnapshot): MessageWithId {
  const data = snapshot.data({ serverTimestamps: 'estimate' });
  return {
    ...data,
    id: snapshot.id,
    timeSent: data.timeSent.toDate(),
    editedAt: data.editedAt?.toDate(),
    deletedAt: data.deletedAt?.toDate(),
  } as MessageWithId;
}

async function assertConversationMembership(
  transaction: Transaction,
  conversationId: string,
  userId: string,
  teamIdValue: unknown,
): Promise<void> {
  if (
    (typeof teamIdValue !== 'string' && typeof teamIdValue !== 'number') ||
    String(teamIdValue).trim() === ''
  ) {
    throw new Error(`Conversation ${conversationId} does not have a valid teamId.`);
  }

  const teamId = String(teamIdValue);
  if (!(await isUserInTeam(userId, teamId, transaction))) {
    throw new Error(`User ${userId} is not an active member of team ${teamId}.`);
  }
}

// Discover candidates by timestamp, then re-read each document in the transaction.
async function getLatestMessagesForTransaction(
  transaction: Transaction,
  conversationId: string,
  count: number,
  alreadyReadMessage: DocumentSnapshot,
  searchAllCandidates = false,
): Promise<DocumentSnapshot[]> {
  const messagesRef = messagesCollection(conversationId);
  const messagesSnapshot = await getDocs(
    searchAllCandidates
      ? query(messagesRef, orderBy('timeSent', 'desc'))
      : query(messagesRef, orderBy('timeSent', 'desc'), limit(count)),
  );
  const latestMessages: DocumentSnapshot[] = [];

  for (const candidate of messagesSnapshot.docs) {
    const message =
      candidate.id === alreadyReadMessage.id
        ? alreadyReadMessage
        : await transaction.get(candidate.ref);
    if (!message.exists()) continue;

    latestMessages.push(message);
    if (latestMessages.length === count) break;
  }

  return latestMessages;
}

export async function getMessages(conversationId: string): Promise<MessageWithId[]> {
  const snapshot = await getDocs(messagesQuery(conversationId));
  return snapshot.docs.map(toMessage);
}

// Calls onMessages with the ordered list every time a message is added, edited, or deleted
export function subscribeToMessages(
  conversationId: string,
  onMessages: (messages: MessageWithId[]) => void,
  onError: (error: FirestoreError) => void,
): Unsubscribe {
  return onSnapshot(
    messagesQuery(conversationId),
    (snapshot) => onMessages(snapshot.docs.map(toMessage)),
    onError,
  );
}

// Subscribe to only the newest message for conversation-list previews.
export function subscribeToLatestMessage(
  conversationId: string,
  onLatestMessage: (message: MessageWithId | null) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(messagesCollection(conversationId), orderBy('timeSent', 'desc'), limit(1)),
    (snapshot) => {
      try {
        const latestMessage = snapshot.docs[0];
        onLatestMessage(latestMessage ? toMessage(latestMessage) : null);
      } catch (error) {
        onError(
          error instanceof Error
            ? error
            : new Error("Unable to read the latest message."),
        );
      }
    },
    onError,
  );
}

// Saves the message and updates the conversation's latest message fields atomically.
export async function sendMessage(conversationId: string, text: string): Promise<void> {
  const senderId = currentUserId();
  const conversationRef = doc(db, 'Conversations', conversationId);
  const conversationSnapshot = await getDoc(conversationRef);
  if (!conversationSnapshot.exists()) {
    throw new Error(`Conversation ${conversationId} does not exist.`);
  }

  const conversationData = conversationSnapshot.data();
  const conversationTeamId = conversationData.teamId;
  const conversationParticipantIds = conversationData.participantIds;
  if (
    (typeof conversationTeamId !== 'string' &&
      typeof conversationTeamId !== 'number') ||
    String(conversationTeamId).trim() === ''
  ) {
    throw new Error(`Conversation ${conversationId} does not have a valid teamId.`);
  }
  if (!Array.isArray(conversationParticipantIds) || conversationParticipantIds.length === 0) {
    throw new Error(
      `Conversation ${conversationId} does not have valid participantIds.`,
    );
  }
  const participantIds = [
    ...new Set(
      conversationParticipantIds.map((participantId: unknown) => {
        if (
          (typeof participantId !== 'string' &&
            typeof participantId !== 'number') ||
          String(participantId).trim() === ''
        ) {
          throw new Error(
            `Conversation ${conversationId} does not have valid participantIds.`,
          );
        }
        return String(participantId);
      }),
    ),
  ];

  const teamId = String(conversationTeamId);
  const isMember = await isUserInTeam(senderId, teamId);
  if (!isMember) {
    throw new Error(`User ${senderId} is not an active member of team ${teamId}.`);
  }

  const messageRef = doc(messagesCollection(conversationId));
  const sentAt = serverTimestamp();

  await runTransaction(db, async (transaction) => {
    transaction.set(messageRef, {
      conversationId,
      senderId,
      text,
      type: 'text',
      timeSent: sentAt,
    });
    transaction.update(conversationRef, {
      lastMessageAt: sentAt,
      lastMessageSenderId: senderId,
      lastMessageText: text,
    });
  });

  const savedMessage = await getDoc(messageRef);
  if (!savedMessage.exists()) {
    throw new Error(`Message ${messageRef.id} was not saved.`);
  }
  const timeSent = savedMessage.data().timeSent?.toDate?.();
  if (!(timeSent instanceof Date)) {
    throw new Error(`Message ${messageRef.id} has no valid timeSent.`);
  }

  await Promise.all(
    participantIds.map((userId) =>
      updateConversationMessageNotification(
        userId,
        conversationId,
        teamId,
        senderId,
        text,
        timeSent,
      ),
    ),
  );
}

// Edits the current user's own message and updates its latest-message text when applicable.
export async function editMessage(
  conversationId: string,
  messageId: string,
  text: string,
): Promise<void> {
  const userId = currentUserId();
  const messageRef = doc(db, 'Conversations', conversationId, 'messages', messageId);
  const conversationRef = doc(db, 'Conversations', conversationId);

  await runTransaction(db, async (transaction) => {
    const message = await transaction.get(messageRef);
    if (!message.exists()) {
      throw new Error(`Message ${messageId} does not exist in conversation ${conversationId}.`);
    }
    const conversation = await transaction.get(conversationRef);
    if (!conversation.exists()) {
      throw new Error(`Conversation ${conversationId} does not exist.`);
    }

    await assertConversationMembership(
      transaction,
      conversationId,
      userId,
      conversation.data().teamId,
    );
    if (message.data().senderId !== userId) {
      throw new Error('You can only edit your own messages.');
    }

    const latestMessages = await getLatestMessagesForTransaction(
      transaction,
      conversationId,
      1,
      message,
    );
    const isLatestMessage = latestMessages[0]?.id === messageId;

    transaction.update(messageRef, {
      text,
      editedAt: serverTimestamp(),
    });
    if (isLatestMessage) {
      transaction.update(conversationRef, { lastMessageText: text });
    }
  });
}

// Deletes the current user's own message and refreshes the latest-message fields if needed.
export async function deleteMessage(conversationId: string, messageId: string): Promise<void> {
  const userId = currentUserId();
  const messageRef = doc(db, 'Conversations', conversationId, 'messages', messageId);
  const conversationRef = doc(db, 'Conversations', conversationId);

  await runTransaction(db, async (transaction) => {
    const message = await transaction.get(messageRef);
    if (!message.exists()) {
      throw new Error(`Message ${messageId} does not exist in conversation ${conversationId}.`);
    }
    const conversation = await transaction.get(conversationRef);
    if (!conversation.exists()) {
      throw new Error(`Conversation ${conversationId} does not exist.`);
    }

    await assertConversationMembership(
      transaction,
      conversationId,
      userId,
      conversation.data().teamId,
    );
    if (message.data().senderId !== userId) {
      throw new Error('You can only delete your own messages.');
    }

    const latestMessages = await getLatestMessagesForTransaction(
      transaction,
      conversationId,
      2,
      message,
      true,
    );
    const latestMessage = latestMessages[0];
    const nextLatestMessage = latestMessages[1];

    transaction.delete(messageRef);
    if (latestMessage?.id === messageId) {
      const nextLatestData = nextLatestMessage?.data();
      transaction.update(conversationRef, {
        lastMessageAt: nextLatestData?.timeSent ?? null,
        lastMessageSenderId: nextLatestData?.senderId ?? null,
        lastMessageText: nextLatestData?.text ?? null,
      });
    }
  });
}

// Turns an error from a chat operation into a message the chat screen can show
export function getMessageError(err: unknown): string {
  if (!(err instanceof FirebaseError)) {
    // our own checks, not a firebase error
    return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
  }

  switch (err.code) {
    case 'permission-denied':
      return "You don't have permission to do that in this chat.";
    case 'unavailable':
      return 'No internet connection. Check your connection and try again.';
    default:
      return 'Something went wrong. Please try again.';
  }
}
