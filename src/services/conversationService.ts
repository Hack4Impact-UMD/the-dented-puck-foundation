import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  type QueryDocumentSnapshot,
  type Unsubscribe,
  writeBatch,
  where,
} from "firebase/firestore";
import { auth, db } from "@/firebase";
import type { MessageRowConversation } from "@/components/chats/MessageRow";
import { createNotification } from "@/services/notificationService";
import {
  firestoreIdVariants,
  getShortUserInfo,
  isUserInTeam,
  getTeamsUserIds,
  isUserStaff,
} from "@/services/teamService";
import type {
  Channel,
  ConversationType,
  ConversationWithId,
  MessageWithId,
  UserChannels,
  UserReadStamp,
} from "@/types";

export class DuplicateConversationError extends Error {
  constructor() {
    super(
      "A conversation with this set of people already exists, please find it in your messages list.",
    );
    this.name = "DuplicateConversationError";
  }
}

function mapConversationDocument(
  conversationSnapshot: QueryDocumentSnapshot,
): ConversationWithId {
  const conversation = conversationSnapshot.data({
    serverTimestamps: "estimate",
  });
  const createdAt = timestampToDate(conversation.createdAt);
  if (!createdAt) {
    throw new Error(
      `Conversation ${conversationSnapshot.id} has no valid createdAt.`,
    );
  }
  if (!Array.isArray(conversation.participantIds)) {
    throw new Error(
      `Conversation ${conversationSnapshot.id} has invalid participantIds.`,
    );
  }

  const lastMessageAt = timestampToDate(conversation.lastMessageAt);
  return {
    id: conversationSnapshot.id,
    teamId: String(conversation.teamId),
    type: conversation.type,
    participantIds: conversation.participantIds.map(String),
    ...(conversation.channelKind === "admins" ||
    conversation.channelKind === "team"
      ? { channelKind: conversation.channelKind }
      : {}),
    lastMessageAt,
    lastMessageSenderId: conversation.lastMessageSenderId ?? null,
    lastMessageText: conversation.lastMessageText ?? null,
    createdAt,
  };
}

// Fetch the user's conversations of a given type for a team.
export async function fetchConversationsForUserAndTeam(
  userId: string,
  teamId: string,
  type: ConversationType,
): Promise<ConversationWithId[]> {
  const teamIdVariants = firestoreIdVariants(teamId);
  const startedAt = Date.now();
  console.info("[conversationService] Fetching conversations.", {
    userId,
    teamId,
    teamIdVariants,
    type,
  });
  const snapshots = await Promise.all(
    teamIdVariants.map(async (firestoreTeamId) => {
      const snapshot = await getDocs(
        query(
          collection(db, "Conversations"),
          where("teamId", "==", firestoreTeamId),
          where("type", "==", type),
          where("participantIds", "array-contains", userId),
        ),
      );
      console.info("[conversationService] Conversation query completed.", {
        firestoreTeamId,
        type,
        documentCount: snapshot.size,
        documentIds: snapshot.docs.map((document) => document.id),
      });
      return snapshot;
    }),
  );
  const documentsById = new Map(
    snapshots.flatMap((snapshot) =>
      snapshot.docs.map((conversationSnapshot) => [
        conversationSnapshot.id,
        conversationSnapshot,
      ]),
    ),
  );

  const conversations = [...documentsById.values()].map(
    mapConversationDocument,
  );
  console.info("[conversationService] Conversations fetched and mapped.", {
    userId,
    teamId,
    type,
    queryDocumentCount: snapshots.reduce(
      (count, snapshot) => count + snapshot.size,
      0,
    ),
    uniqueConversationCount: conversations.length,
    conversations,
    durationMs: Date.now() - startedAt,
  });
  return conversations;
}

// Listen for conversation creation, membership, and latest-message metadata changes.
export function subscribeToConversationsForUserAndTeam(
  userId: string,
  teamId: string,
  type: ConversationType,
  onConversations: (conversations: ConversationWithId[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const teamIdVariants = firestoreIdVariants(teamId);
  const snapshotsByTeamId = new Map<
    string | number,
    Map<string, QueryDocumentSnapshot>
  >();
  const unsubscribes = teamIdVariants.map((firestoreTeamId) =>
    onSnapshot(
      query(
        collection(db, "Conversations"),
        where("teamId", "==", firestoreTeamId),
        where("type", "==", type),
        where("participantIds", "array-contains", userId),
      ),
      (snapshot) => {
        snapshotsByTeamId.set(
          firestoreTeamId,
          new Map(snapshot.docs.map((conversation) => [conversation.id, conversation])),
        );
        if (snapshotsByTeamId.size !== teamIdVariants.length) return;

        const documentsById = new Map(
          [...snapshotsByTeamId.values()].flatMap((snapshot) => [
            ...snapshot.entries(),
          ]),
        );
        try {
          onConversations(
            [...documentsById.values()].map(mapConversationDocument),
          );
        } catch (error) {
          onError(
            error instanceof Error
              ? error
              : new Error("Unable to map conversation updates."),
          );
        }
      },
      onError,
    ),
  );

  return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
}

// Build chat-list rows from conversations and their latest message activity.
export async function convertConvListToMessageRowConvList(
  conversations: ConversationWithId[],
): Promise<MessageRowConversation[]> {
  const startedAt = Date.now();
  console.info("[conversationService] Building message rows.", {
    conversationCount: conversations.length,
    conversationIds: conversations.map((conversation) => conversation.id),
  });
  const rows = await Promise.all(
    conversations.map(async (conversation) => {
      // Messages are nested under the conversation's Firestore document.
      const messagesRef = collection(
        db,
        "Conversations",
        conversation.id,
        "messages",
      );
      const participants = await Promise.all(
        conversation.participantIds.map(async (participantId) => {
          const [userInfo, messagesSnapshot] = await Promise.all([
            getShortUserInfo(participantId),
            getDocs(
              query(
                messagesRef,
                where("senderId", "in", firestoreIdVariants(participantId)),
                orderBy("timeSent", "desc"),
                limit(1),
              ),
            ),
          ]);
          const latestMessage = messagesSnapshot.docs[0]?.data();
          console.info(
            "[conversationService] Loaded conversation participant activity.",
            {
              conversationId: conversation.id,
              participantId,
              profileLoaded: true,
              latestMessageFound: Boolean(latestMessage),
              latestMessageTime: latestMessage?.timeSent.toMillis() ?? null,
            },
          );

          return {
            userInfo,
            latestMessage,
            updatedAt: latestMessage?.timeSent.toMillis() ?? 0,
          };
        }),
      );

      // The newest participant message supplies the preview and conversation time.
      const mostRecentMessage = participants
        .filter((participant) => participant.latestMessage)
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];

      // Active participants sort by latest message; inactive ones sort by name.
      const orderedParticipants = [...participants].sort((a, b) => {
        if (a.latestMessage && b.latestMessage) {
          return (
            b.updatedAt - a.updatedAt ||
            a.userInfo.name.localeCompare(b.userInfo.name)
          );
        }
        if (a.latestMessage) return -1;
        if (b.latestMessage) return 1;
        return a.userInfo.name.localeCompare(b.userInfo.name);
      });

      return {
        id: conversation.id,
        participants: orderedParticipants.map(
          (participant) => participant.userInfo.name,
        ),
        isStaff: mostRecentMessage
          ? isUserStaff(mostRecentMessage.userInfo)
          : false,
        hasMessage: mostRecentMessage !== undefined,
        lastSender: mostRecentMessage?.userInfo.name ?? "",
        lastMessage: mostRecentMessage?.latestMessage.text ?? "",
        updatedAt: mostRecentMessage?.updatedAt ?? 0,
        unread: 0,
      };
    }),
  );

  // Show the most recently active conversations first.
  const sortedRows = rows.sort((a, b) => b.updatedAt - a.updatedAt);
  console.info("[conversationService] Message rows built.", {
    rowCount: sortedRows.length,
    rows: sortedRows.map((row) => ({
      id: row.id,
      participantCount: row.participants.length,
      isStaff: row.isStaff,
      hasMessage: row.hasMessage,
      updatedAt: row.updatedAt,
      unread: row.unread,
    })),
    durationMs: Date.now() - startedAt,
  });
  return sortedRows;
}

// Create a team conversation for the requested participant set.
export async function createConversation(
  teamId: string,
  participantIds: string[],
  type: ConversationType,
  channelKind?: "admins" | "team",
): Promise<ConversationWithId> {
  console.info("[conversationService] Creating conversation.", {
    teamId,
    type,
    channelKind: channelKind ?? null,
    participantCount: participantIds.length,
    participantIds,
  });
  const teamMemberIds = await getTeamsUserIds(teamId);
  const teamMemberIdStrings = teamMemberIds.map((id) => id.toString());
  const invalidParticipant = (
    await Promise.all(
      participantIds.map(async (participantId) => {
        if (teamMemberIdStrings.includes(participantId)) {
          return null;
        }

        if (type === "group") {
          const participant = await getShortUserInfo(participantId);
          return participant.role === "contact" ? null : participantId;
        }

        return participantId;
      }),
    )
  ).find((participantId) => participantId !== null);

  // Verify that every participant is allowed for this conversation type.
  if (invalidParticipant) {
    throw new Error(
      type === "group"
        ? `User ${invalidParticipant} is not an active team member or contact for team ${teamId}.`
        : `User ${invalidParticipant} is not an active member of team ${teamId}.`,
    );
  }

  if (
    type === "dm" &&
    (await hasExistingDirectConversation(teamId, participantIds))
  ) {
    throw new DuplicateConversationError();
  }

  const conversationId = doc(collection(db, "Conversations")).id;
  const createdAt = new Date();

  const conversation: ConversationWithId = {
    id: conversationId,
    teamId: String(teamId),
    type,
    participantIds: participantIds.map(String),
    lastMessageAt: null,
    lastMessageSenderId: null,
    lastMessageText: null,
    createdAt,
    ...(channelKind ? { channelKind } : {}),
  };
  const batch = writeBatch(db);
  batch.set(doc(db, "Conversations", conversationId), {
    teamId: String(teamId),
    participantIds: participantIds.map(String),
    type,
    lastMessageAt: null,
    lastMessageSenderId: null,
    lastMessageText: null,
    createdAt: serverTimestamp(),
    ...(channelKind ? { channelKind } : {}),
  });
  const initialLastReadAt: UserReadStamp = new Date(0);
  for (const participantId of new Set(participantIds.map(String))) {
    batch.set(
      doc(db, "Users", participantId, "ConversationStates", conversationId),
      { lastReadAt: initialLastReadAt },
    );
  }
  await batch.commit();

  const notificationRecipientIds = [...new Set(conversation.participantIds)];
  await Promise.all(
    notificationRecipientIds.map((userId) =>
      createNotification(
        userId,
        "message",
        "A new conversation has been created!",
        `Conversation ${conversationId} has just been created for you. Feel free to chat with teammates and get to know everyone!`,
        conversationId,
        String(teamId),
        1,
      ),
    ),
  );

  console.info("[conversationService] Conversation created.", {
    conversationId,
    teamId,
    type,
    channelKind: channelKind ?? null,
    participantCount: conversation.participantIds.length,
  });
  return conversation;
}

// Add an active team member to an existing group conversation.
export async function addUserToGroupConversation(
  userId: string,
  conversationId: string,
): Promise<void> {
  const conversationRef = doc(db, "Conversations", conversationId);

  await runTransaction(db, async (transaction) => {
    const conversationSnapshot = await transaction.get(conversationRef);
    if (!conversationSnapshot.exists()) {
      throw new Error(`Conversation ${conversationId} does not exist.`);
    }

    const conversation = conversationSnapshot.data();
    if (conversation.type !== "group") {
      throw new Error(`Conversation ${conversationId} is not a group chat.`);
    }

    const teamId = String(conversation.teamId ?? "");
    if (!teamId || !(await isUserInTeam(userId, teamId, transaction))) {
      throw new Error(
        `User ${userId} is not an active member of the conversation's team.`,
      );
    }

    if (!Array.isArray(conversation.participantIds)) {
      throw new Error(
        `Conversation ${conversationId} has invalid participantIds.`,
      );
    }

    const participantIds = conversation.participantIds.map(String);
    if (!participantIds.includes(userId)) {
      transaction.update(conversationRef, {
        participantIds: [...participantIds, userId],
      });
    }
  });
}

// Add a joining staff member to the team's group channel and every admin channel.
export async function addUserToTeamGroupChats(
  userId: string,
  teamId: string,
): Promise<void> {
  const snapshots = await Promise.all(
    firestoreIdVariants(teamId).map((firestoreTeamId) =>
      getDocs(
        query(
          collection(db, "Conversations"),
          where("teamId", "==", firestoreTeamId),
          where("type", "==", "group"),
        ),
      ),
    ),
  );
  const conversationsById = new Map(
    snapshots.flatMap((snapshot) =>
      snapshot.docs.map((conversation) => [conversation.id, conversation]),
    ),
  );
  const conversations = [...conversationsById.values()];
  const teamChannel = conversations.find(
    (conversation) => conversation.data().channelKind === "team",
  );
  const adminChannels = conversations.filter(
    (conversation) => conversation.data().channelKind === "admins",
  );

  if (teamChannel) {
    await addUserToGroupConversation(userId, teamChannel.id);
  }
  await Promise.all(
    adminChannels.map((channel) =>
      addUserToGroupConversation(userId, channel.id),
    ),
  );
}

function timestampToDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (value === null || typeof value !== "object" || !("toDate" in value)) {
    return null;
  }
  const toDate = value.toDate;
  if (typeof toDate !== "function") return null;
  const date = toDate.call(value);
  return date instanceof Date ? date : null;
}

export async function markConversationRead(
  conversationId: string,
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("You need to be signed in.");

  const userId = user.uid;
  const conversationRef = doc(db, "Conversations", conversationId);
  const stateRef = doc(
    db,
    "Users",
    userId,
    "ConversationStates",
    conversationId,
  );

  await runTransaction(db, async (transaction) => {
    const conversationSnapshot = await transaction.get(conversationRef);
    if (!conversationSnapshot.exists()) {
      throw new Error(`Conversation ${conversationId} does not exist.`);
    }

    const participantIds = conversationSnapshot.data().participantIds;
    if (
      !Array.isArray(participantIds) ||
      !participantIds.map(String).includes(userId)
    ) {
      throw new Error(
        `User ${userId} is not a participant in conversation ${conversationId}.`,
      );
    }

    const stateSnapshot = await transaction.get(stateRef);
    if (!stateSnapshot.exists()) {
      transaction.set(stateRef, { lastReadAt: serverTimestamp() });
      return;
    }

    transaction.update(stateRef, { lastReadAt: serverTimestamp() });
  });
}

// Count messages newer than the signed-in user's read timestamp.
export async function getUnreadMessageCount(
  conversationId: string,
): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error("You need to be signed in.");

  const userId = user.uid;
  const conversationRef = doc(db, "Conversations", conversationId);
  const stateRef = doc(
    db,
    "Users",
    userId,
    "ConversationStates",
    conversationId,
  );

  return runTransaction(db, async (transaction) => {
    const [conversationSnapshot, stateSnapshot] = await Promise.all([
      transaction.get(conversationRef),
      transaction.get(stateRef),
    ]);
    if (!conversationSnapshot.exists()) {
      throw new Error(`Conversation ${conversationId} does not exist.`);
    }

    const participantIds = conversationSnapshot.data().participantIds;
    if (
      !Array.isArray(participantIds) ||
      !participantIds.map(String).includes(userId)
    ) {
      throw new Error(
        `User ${userId} is not a participant in conversation ${conversationId}.`,
      );
    }

    const lastReadAtValue = stateSnapshot.exists()
      ? timestampToDate(stateSnapshot.data().lastReadAt)
      : new Date(0);
    if (!lastReadAtValue) {
      throw new Error(
        `Conversation state for user ${userId} and conversation ${conversationId} has no valid lastReadAt.`,
      );
    }
    const lastReadAt: UserReadStamp = lastReadAtValue;

    const messageDocuments = await getDocs(
      collection(db, "Conversations", conversationId, "messages"),
    );
    const messages = await Promise.all(
      messageDocuments.docs.map((message) => transaction.get(message.ref)),
    );

    return messages.reduce((unreadCount, message) => {
      if (!message.exists()) return unreadCount;

      const timeSent = timestampToDate(message.data().timeSent);
      if (!timeSent) {
        throw new Error(
          `Message ${message.id} in conversation ${conversationId} has no valid timeSent.`,
        );
      }

      return timeSent.getTime() > lastReadAt.getTime()
        ? unreadCount + 1
        : unreadCount;
    }, 0);
  });
}

export type ConversationUnreadCount = {
  conversationId: string;
  type: ConversationType;
  unread: number;
};

export async function getUnreadMessageCountsForConversations(
  conversations: Pick<ConversationWithId, "id" | "type">[],
): Promise<ConversationUnreadCount[]> {
  return Promise.all(
    conversations.map(async ({ id, type }) => ({
      conversationId: id,
      type,
      unread: await getUnreadMessageCount(id),
    })),
  );
}

export async function getUnreadMessageCountForTeam(
  teamId: string,
): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error("You need to be signed in.");

  const [groupConversations, directConversations] = await Promise.all([
    fetchConversationsForUserAndTeam(user.uid, teamId, "group"),
    fetchConversationsForUserAndTeam(user.uid, teamId, "dm"),
  ]);
  const conversationCounts = await Promise.all(
    [...groupConversations, ...directConversations].map((conversation) =>
      getUnreadMessageCount(conversation.id),
    ),
  );
  return conversationCounts.reduce((total, count) => total + count, 0);
}

function sameParticipantSet(
  participantIds: string[],
  expectedParticipantIds: string[],
): boolean {
  const participants = new Set(participantIds.map(String));
  const expectedParticipants = new Set(expectedParticipantIds.map(String));
  return (
    participants.size === expectedParticipants.size &&
    [...expectedParticipants].every((participantId) =>
      participants.has(participantId),
    )
  );
}

async function hasExistingDirectConversation(
  teamId: string,
  participantIds: string[],
): Promise<boolean> {
  const expectedParticipantIds = [...new Set(participantIds.map(String))];
  if (expectedParticipantIds.length === 0) return false;

  const snapshots = await Promise.all(
    firestoreIdVariants(teamId).map((firestoreTeamId) =>
      getDocs(
        query(
          collection(db, "Conversations"),
          where("teamId", "==", firestoreTeamId),
          where("type", "==", "dm"),
          where("participantIds", "array-contains", expectedParticipantIds[0]),
        ),
      ),
    ),
  );
  const conversationsById = new Map(
    snapshots.flatMap((snapshot) =>
      snapshot.docs.map((conversation) => [conversation.id, conversation]),
    ),
  );

  return [...conversationsById.values()].some((conversation) => {
    const existingParticipantIds = conversation.data().participantIds;
    return (
      Array.isArray(existingParticipantIds) &&
      sameParticipantSet(existingParticipantIds, expectedParticipantIds)
    );
  });
}

// Separate team and staff channels by their intended membership.
export async function categorizeChannels(
  conversations: ConversationWithId[],
  userId: string,
  teamMemberIds: string[],
  adminParticipantIds: string[],
): Promise<UserChannels> {
  console.info("[conversationService] Categorizing user channels.", {
    userId,
    conversationCount: conversations.length,
    teamMemberIds,
    adminParticipantIds,
    conversations: conversations.map((conversation) => ({
      id: conversation.id,
      type: conversation.type,
      channelKind: conversation.channelKind ?? null,
      participantCount: conversation.participantIds.length,
    })),
  });
  const groupConversations = conversations.filter(
    (conversation) => conversation.type === "group",
  );
  const matchingTeamChannels = groupConversations.filter((conversation) =>
    sameParticipantSet(conversation.participantIds, teamMemberIds),
  );
  const matchingAdminChannels = groupConversations.filter((conversation) =>
    sameParticipantSet(conversation.participantIds, adminParticipantIds),
  );

  const teamChannel =
    matchingTeamChannels.find(
      (conversation) => conversation.channelKind === "team",
    ) ??
    matchingTeamChannels.find(
      (conversation) => conversation.channelKind !== "admins",
    ) ??
    null;
  const adminChannel =
    matchingAdminChannels.find(
      (conversation) => conversation.channelKind === "admins",
    ) ??
    matchingAdminChannels.find(
      (conversation) =>
        conversation.channelKind !== "team" &&
        conversation !== teamChannel,
    ) ??
    null;

  const userChannels = {
    adminChannel,
    teamChannel,
  };
  console.info("[conversationService] Channels categorized.", {
    adminChannelId: adminChannel?.id ?? null,
    teamChannelId: teamChannel?.id ?? null,
  });
  return userChannels;
}

// Ensure missing channels exist before returning the user's channel list.
export async function fetchOrCreateTeamChannelsForUser(
  userId: string,
  teamId: string,
): Promise<UserChannels> {
  console.info("[conversationService] Ensuring team channels.", {
    userId,
    teamId,
  });
  const teamMemberIds = await getTeamsUserIds(teamId);
  if (!teamMemberIds.includes(userId)) {
    throw new Error(`User ${userId} is not an active member of team ${teamId}.`);
  }

  const memberProfiles = await Promise.all(
    teamMemberIds.map((participantId) => getShortUserInfo(participantId)),
  );
  const staffParticipantIds = memberProfiles
    .filter(isUserStaff)
    .map((profile) => profile.userId);
  const adminParticipantIds = [...new Set([...staffParticipantIds, userId])];

  const loadChannels = async () => {
    const conversations = await fetchConversationsForUserAndTeam(
      userId,
      teamId,
      "group",
    );
    return categorizeChannels(
      conversations,
      userId,
      teamMemberIds,
      adminParticipantIds,
    );
  };

  let userChannels = await loadChannels();
  const channelsToCreate: Promise<ConversationWithId>[] = [];
  if (!userChannels.teamChannel) {
    console.info("[conversationService] Team channel is missing.", {
      userId,
      teamId,
      participantCount: teamMemberIds.length,
    });
    channelsToCreate.push(
      createConversation(teamId, teamMemberIds, "group", "team"),
    );
  }
  if (!userChannels.adminChannel) {
    console.info("[conversationService] Admin channel is missing.", {
      userId,
      teamId,
      participantCount: adminParticipantIds.length,
    });
    channelsToCreate.push(
      createConversation(teamId, adminParticipantIds, "group", "admins"),
    );
  }

  if (channelsToCreate.length > 0) {
    await Promise.all(channelsToCreate);
    console.info("[conversationService] Missing channels created; reloading.", {
      userId,
      teamId,
      createdCount: channelsToCreate.length,
    });
    userChannels = await loadChannels();
  }

  console.info("[conversationService] Team channels ready.", {
    userId,
    teamId,
    adminChannelId: userChannels.adminChannel?.id ?? null,
    teamChannelId: userChannels.teamChannel?.id ?? null,
  });
  return userChannels;
}

// Fetch the latest message and normalize Firestore's timestamp and sender ID.
async function fetchLatestConversationMessage(
  conversationId: string,
): Promise<MessageWithId | null> {
  console.info("[conversationService] Fetching latest channel message.", {
    conversationId,
    orderBy: "timeSent desc",
    limit: 1,
  });
  const messagesSnapshot = await getDocs(
    query(
      collection(
        db,
        "Conversations",
        conversationId,
        "messages",
      ),
      orderBy("timeSent", "desc"),
      limit(1),
    ),
  );
  const latestMessage = messagesSnapshot.docs[0];
  if (!latestMessage) {
    console.info("[conversationService] No channel messages found.", {
      conversationId,
    });
    return null;
  }

  const data = latestMessage.data();
  const message = {
    id: latestMessage.id,
    conversationId,
    type: data.type ?? "text",
    senderId: data.senderId.toString(),
    text: data.text,
    timeSent: data.timeSent.toDate(),
  };
  console.info("[conversationService] Latest channel message fetched.", {
    conversationId,
    messageId: message.id,
    type: message.type,
    senderId: message.senderId,
    timeSent: message.timeSent.toISOString(),
    textLength: typeof message.text === "string" ? message.text.length : null,
  });
  return message;
}

// Convert the user's admin and team conversations into channel types
export async function convertUserChannelsToChannels(
  userChannels: UserChannels,
): Promise<Channel[]> {
  const channelEntries = [
    { id: "admins", conversation: userChannels.adminChannel },
    { id: "team", conversation: userChannels.teamChannel },
  ].filter(
    (
      entry,
    ): entry is {
      id: "admins" | "team";
      conversation: ConversationWithId;
    } => entry.conversation !== null,
  );

  console.info(
    "[conversationService] Converting user conversations to channels.",
    {
      channels: channelEntries.map(({ id, conversation }) => ({
        id,
        conversationId: conversation.id,
      })),
    },
  );
  const channels = await Promise.all(
    channelEntries.map(async ({ id, conversation }) => {
      const latestMessage = await fetchLatestConversationMessage(
        conversation.id,
      );
      const lastSender = latestMessage
        ? await getShortUserInfo(latestMessage.senderId)
        : null;
      const name = id[0].toUpperCase() + id.slice(1);

      return {
        id,
        conversationId: conversation.id,
        name,
        hasMessage: latestMessage !== null,
        lastSender: lastSender?.name ?? "",
        lastMessage: latestMessage?.text ?? "",
        updatedAt: latestMessage?.timeSent.getTime() ?? 0,
        unread: 0,
      };
    }),
  );
  console.info("[conversationService] Channels converted.", {
    channelCount: channels.length,
    channels: channels.map((channel) => ({
      id: channel.id,
      hasMessage: channel.hasMessage,
      hasLastSender: Boolean(channel.lastSender),
      updatedAt: channel.updatedAt,
      unread: channel.unread,
    })),
  });
  return channels;
}
