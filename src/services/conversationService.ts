import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import { db } from "@/firebase";
import type { MessageRowConversation } from "@/components/chats/MessageRow";
import {
  firestoreIdVariants,
  getShortUserInfo,
  getTeamsUserIds,
  isUserStaff,
} from "@/services/teamService";
import type {
  Channel,
  ConversationType,
  ConversationWithId,
  MessageWithId,
  UserChannels,
} from "@/types";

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
    (conversationSnapshot) => {
      const conversation = conversationSnapshot.data();
      return {
        id: String(
          conversation.conversationId ??
            conversationSnapshot.id.replace(/^conversation_/, ""),
        ),
        teamId: String(conversation.teamId),
        type: conversation.type,
        participantIds: conversation.participantIds.map(String),
      };
    },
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
      // Messages are nested under the Firestore document, whose ID has a prefix.
      const messagesRef = collection(
        db,
        "Conversations",
        `conversation_${conversation.id}`,
        "messages",
      );
      // Fetch each participant's profile and newest message concurrently.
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
        lastMessage: mostRecentMessage?.latestMessage.text ?? "",
        updatedAt: mostRecentMessage?.updatedAt ?? 0,
        unread: Math.floor(Math.random() * 3),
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
      hasLastMessage: Boolean(row.lastMessage),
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
): Promise<ConversationWithId> {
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

  const generatedId = doc(collection(db, "Conversations")).id;
  const conversationId = generatedId;

  const conversation: ConversationWithId = {
    id: conversationId,
    teamId: String(teamId),
    type,
    participantIds: participantIds.map(String),
  };
  await setDoc(doc(db, "Conversations", `conversation_${conversationId}`), {
    conversationId,
    teamId: String(teamId),
    participantIds: participantIds.map(String),
    type,
  });

  return conversation;
}

// Separate the user's admin and team group channels.
export async function categorizeChannels(
  conversations: ConversationWithId[],
  userId: string,
): Promise<UserChannels> {
  console.info("[conversationService] Categorizing user channels.", {
    userId,
    conversationCount: conversations.length,
    conversations: conversations.map((conversation) => ({
      id: conversation.id,
      type: conversation.type,
      participantCount: conversation.participantIds.length,
    })),
  });
  if (
    conversations.length > 2 ||
    conversations.some((conversation) => conversation.type !== "group")
  ) {
    throw new Error(
      "Channels must contain no more than two group conversations.",
    );
  }

  let adminChannel: ConversationWithId | null = null;

  for (const conversation of conversations) {
    if (!conversation.participantIds.includes(userId)) {
      continue;
    }

    const participantProfiles = await Promise.all(
      conversation.participantIds
        .filter((participantId) => participantId !== userId)
        .map((participantId) => getShortUserInfo(participantId)),
    );
    console.info("[conversationService] Evaluated channel participants.", {
      conversationId: conversation.id,
      otherParticipantCount: participantProfiles.length,
      staffParticipantCount: participantProfiles.filter(isUserStaff).length,
    });

    if (participantProfiles.every((profile) => !isUserStaff(profile))) {
      adminChannel = conversation;
      break;
    }
  }

  const teamChannel =
    conversations.find((conversation) => conversation !== adminChannel) ?? null;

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
        `conversation_${conversationId}`,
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
        name,
        lastSender: lastSender?.name ?? "",
        lastMessage: latestMessage?.text ?? "",
        updatedAt: latestMessage?.timeSent.getTime() ?? 0,
        unread: Math.floor(Math.random() * 3),
      };
    }),
  );
  console.info("[conversationService] Channels converted.", {
    channelCount: channels.length,
    channels: channels.map((channel) => ({
      id: channel.id,
      hasLastSender: Boolean(channel.lastSender),
      hasLastMessage: Boolean(channel.lastMessage),
      updatedAt: channel.updatedAt,
      unread: channel.unread,
    })),
  });
  return channels;
}
