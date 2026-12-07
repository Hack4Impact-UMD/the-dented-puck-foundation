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
        ...(conversation.channelKind === "admins" ||
        conversation.channelKind === "team"
          ? { channelKind: conversation.channelKind }
          : {}),
      };
    },
  );
  return conversations;
}

// Build chat-list rows from conversations and their latest message activity.
export async function convertConvListToMessageRowConvList(
  conversations: ConversationWithId[],
): Promise<MessageRowConversation[]> {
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
            // A participant without a readable Users doc shouldn't hide the whole DM list.
            getShortUserInfo(participantId).catch(() => ({
              name: "Unknown user",
              role: "player" as const,
              userId: participantId,
            })),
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
        participantIds: orderedParticipants.map(
          (participant) => participant.userInfo.userId,
        ),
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
  return sortedRows;
}

// Create a team conversation for the requested participant set.
export async function createConversation(
  teamId: string,
  participantIds: string[],
  type: ConversationType,
  channelKind?: "admins" | "team",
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
    ...(channelKind ? { channelKind } : {}),
  };
  await setDoc(doc(db, "Conversations", `conversation_${conversationId}`), {
    conversationId,
    teamId: String(teamId),
    participantIds: participantIds.map(String),
    type,
    ...(channelKind ? { channelKind } : {}),
  });

  return conversation;
}

function sameParticipantSet(
  participantIds: string[],
  expectedParticipantIds: string[],
): boolean {
  const participants = new Set(participantIds);
  return (
    participants.size === expectedParticipantIds.length &&
    expectedParticipantIds.every((participantId) =>
      participants.has(participantId),
    )
  );
}

// Separate team and staff channels by their intended membership.
export async function categorizeChannels(
  conversations: ConversationWithId[],
  userId: string,
  teamMemberIds: string[],
  adminParticipantIds: string[],
): Promise<UserChannels> {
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
  return userChannels;
}

// Ensure missing channels exist before returning the user's channel list.
export async function fetchOrCreateTeamChannelsForUser(
  userId: string,
  teamId: string,
): Promise<UserChannels> {
  const teamMemberIds = await getTeamsUserIds(teamId);
  if (!teamMemberIds.includes(userId)) {
    throw new Error(`User ${userId} is not an active member of team ${teamId}.`);
  }

  // One member with a missing or unreadable Users doc shouldn't break the whole chat list:
  // skip them here (they're treated as non-staff).
  const profileResults = await Promise.allSettled(
    teamMemberIds.map((participantId) => getShortUserInfo(participantId)),
  );
  const memberProfiles = profileResults.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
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
    channelsToCreate.push(
      createConversation(teamId, teamMemberIds, "group", "team"),
    );
  }
  if (!userChannels.adminChannel) {
    channelsToCreate.push(
      createConversation(teamId, adminParticipantIds, "group", "admins"),
    );
  }

  if (channelsToCreate.length > 0) {
    await Promise.all(channelsToCreate);
    userChannels = await loadChannels();
  }

  return userChannels;
}

// Fetch the latest message and normalize Firestore's timestamp and sender ID.
async function fetchLatestConversationMessage(
  conversationId: string,
): Promise<MessageWithId | null> {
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
  return channels;
}
