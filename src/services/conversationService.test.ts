import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { auth } from "@/firebase";
import {
  firestoreIdVariants,
  getShortUserInfo,
  isUserInTeam,
  getTeamsUserIds,
  isUserStaff,
} from "@/services/teamService";
import {
  addUserToGroupConversation,
  addUserToTeamGroupChats,
  convertConvListToMessageRowConvList,
  createConversation,
  DuplicateConversationError,
  fetchOrCreateTeamChannelsForUser,
  getUnreadMessageCount,
  getUnreadMessageCountForTeam,
  getUnreadMessageCountsForConversations,
  markConversationRead,
  subscribeToConversationsForUserAndTeam,
} from "./conversationService";
import { createNotification } from "@/services/notificationService";

jest.mock("@/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "staff-1" } },
}));
jest.mock("@/services/notificationService", () => ({
  createNotification: jest.fn(),
}));
jest.mock("firebase/firestore", () => ({
  collection: jest.fn(() => ({})),
  doc: jest.fn(),
  getDocs: jest.fn(),
  onSnapshot: jest.fn(),
  limit: jest.fn(),
  orderBy: jest.fn(),
  query: jest.fn(),
  runTransaction: jest.fn((_db, callback) => callback(mockTransaction)),
  serverTimestamp: jest.fn(() => new Date(0)),
  where: jest.fn(),
  writeBatch: jest.fn(),
}));
jest.mock("@/services/teamService", () => ({
  firestoreIdVariants: jest.fn((id: string) => [id]),
  getShortUserInfo: jest.fn(),
  getTeamsUserIds: jest.fn(),
  isUserInTeam: jest.fn(),
  isUserStaff: jest.fn(
    (user: { role: string } | string) =>
      typeof user === "string"
        ? !["player", "contact"].includes(user)
        : !["player", "contact"].includes(user.role),
  ),
}));

type ConversationDocument = {
  id: string;
  data: () => ConversationData;
};

type ConversationData = {
    teamId: string;
    type: "group" | "dm";
    participantIds: string[];
    channelKind?: "admins" | "team";
    createdAt: Date;
    lastMessageAt?: Date | null;
    lastMessageSenderId?: string | null;
    lastMessageText?: string | null;
};

type ConversationStateDocument = {
  path: string;
  data: () => { lastReadAt: Date };
};

type BatchReference = { id: string; path: string };
type BatchPayload = ConversationData | { lastReadAt: Date };

const teamId = "team-1";
const staffId = "staff-1";
const playerId = "player-1";
const memberIds = [staffId, playerId];
let conversationDocuments: ConversationDocument[] = [];
let conversationStateDocuments: ConversationStateDocument[] = [];
let generatedId = 0;
let consoleInfo: jest.SpyInstance;
const mockTransaction = {
  get: jest.fn(),
  set: jest.fn(),
  update: jest.fn(),
};

function conversationDocument(
  id: string,
  participantIds: string[],
  channelKind?: "admins" | "team",
): ConversationDocument {
  return {
    id,
    data: () => ({
      teamId,
      type: "group",
      participantIds,
      createdAt: new Date(0),
      ...(channelKind ? { channelKind } : {}),
    }),
  };
}

describe("subscribeToConversationsForUserAndTeam", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() =>
    (firestoreIdVariants as jest.Mock).mockImplementation((id: string) => [id]),
  );

  it("maps live conversation snapshots and returns the listener cleanup", () => {
    const unsubscribe = jest.fn();
    const onConversations = jest.fn();
    const onError = jest.fn();
    (onSnapshot as jest.Mock).mockReturnValue(unsubscribe);

    const stopListening = subscribeToConversationsForUserAndTeam(
      staffId,
      teamId,
      "dm",
      onConversations,
      onError,
    );
    const onSnapshotUpdate = (onSnapshot as jest.Mock).mock.calls[0][1];
    const snapshotData = jest.fn(
      (options?: { serverTimestamps?: string }) => ({
        teamId,
        type: "dm",
        participantIds: [staffId, playerId],
        createdAt:
          options?.serverTimestamps === "estimate"
            ? { toDate: () => new Date(0) }
            : null,
        lastMessageAt: new Date(1),
        lastMessageSenderId: playerId,
        lastMessageText: "Hi",
      }),
    );
    onSnapshotUpdate({
      docs: [
        {
          id: "dm-1",
          data: snapshotData,
        },
      ],
    });

    expect(snapshotData).toHaveBeenCalledWith({
      serverTimestamps: "estimate",
    });
    expect(onConversations).toHaveBeenCalledWith([
      {
        id: "dm-1",
        teamId,
        type: "dm",
        participantIds: [staffId, playerId],
        lastMessageAt: new Date(1),
        lastMessageSenderId: playerId,
        lastMessageText: "Hi",
        createdAt: new Date(0),
      },
    ]);
    stopListening();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("merges live snapshots for string and numeric team IDs", () => {
    const unsubscribe = jest.fn();
    const onConversations = jest.fn();
    const onError = jest.fn();
    (firestoreIdVariants as jest.Mock).mockReturnValue(["208", 208]);
    (onSnapshot as jest.Mock).mockReturnValue(unsubscribe);

    subscribeToConversationsForUserAndTeam(
      staffId,
      "208",
      "dm",
      onConversations,
      onError,
    );

    const stringTeamSnapshot = (onSnapshot as jest.Mock).mock.calls[0][1];
    const numericTeamSnapshot = (onSnapshot as jest.Mock).mock.calls[1][1];
    stringTeamSnapshot({
      docs: [
        {
          id: "string-team-dm",
          data: () => ({
            teamId: "208",
            type: "dm",
            participantIds: [staffId, playerId],
            createdAt: new Date(0),
            lastMessageText: "String team message",
          }),
        },
      ],
    });
    expect(onConversations).not.toHaveBeenCalled();

    numericTeamSnapshot({ docs: [] });
    expect(onConversations).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: "string-team-dm" }),
    ]);

    numericTeamSnapshot({
      docs: [
        {
          id: "numeric-team-dm",
          data: () => ({
            teamId: 208,
            type: "dm",
            participantIds: [staffId, playerId],
            createdAt: new Date(0),
            lastMessageText: "Numeric team message",
          }),
        },
      ],
    });

    expect(onConversations).toHaveBeenLastCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: "string-team-dm" }),
        expect.objectContaining({ id: "numeric-team-dm" }),
      ]),
    );
    expect(onError).not.toHaveBeenCalled();
  });
});

describe("adding a user to a group conversation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTransaction.get.mockReset();
    mockTransaction.update.mockReset();
    (doc as jest.Mock).mockImplementation((...args: unknown[]) => ({
      id: String(args[args.length - 1]),
      path: args.slice(1).map(String).join("/"),
    }));
    (getDocs as jest.Mock).mockImplementation(async () => ({
      docs: conversationDocuments,
      size: conversationDocuments.length,
    }));
    (isUserInTeam as jest.Mock).mockResolvedValue(true);
    (runTransaction as jest.Mock).mockImplementation(
      async (_db, callback) => callback(mockTransaction),
    );
  });

  it("adds an active team member once", async () => {
    mockTransaction.get.mockResolvedValue({
      exists: () => true,
      data: () => ({
        teamId,
        type: "group",
        participantIds: [playerId],
      }),
    });

    await addUserToGroupConversation(staffId, "group-1");

    expect(isUserInTeam).toHaveBeenCalledWith(
      staffId,
      teamId,
      mockTransaction,
    );
    expect(mockTransaction.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: "group-1" }),
      { participantIds: [playerId, staffId] },
    );
  });

  it("rejects users who are not active members of the team", async () => {
    (isUserInTeam as jest.Mock).mockResolvedValue(false);
    mockTransaction.get.mockResolvedValue({
      exists: () => true,
      data: () => ({
        teamId,
        type: "group",
        participantIds: [playerId],
      }),
    });

    await expect(
      addUserToGroupConversation(staffId, "group-1"),
    ).rejects.toThrow("not an active member of the conversation's team");
    expect(mockTransaction.update).not.toHaveBeenCalled();
  });

  it("adds a joining staff member to the team group and every admin group", async () => {
    conversationDocuments = [
      conversationDocument("team-channel", [playerId], "team"),
      conversationDocument("admins-1", [playerId], "admins"),
      conversationDocument("admins-2", [playerId], "admins"),
    ];
    mockTransaction.get.mockImplementation(async (reference: BatchReference) => {
      const conversation = conversationDocuments.find(
        (document) => document.id === reference.id,
      );
      return {
        exists: () => conversation !== undefined,
        data: () => conversation?.data(),
      };
    });

    await addUserToTeamGroupChats(staffId, teamId);

    expect(mockTransaction.update.mock.calls.map(([reference]) => reference.id))
      .toEqual(["team-channel", "admins-1", "admins-2"]);
  });
});

describe("fetchOrCreateTeamChannelsForUser", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    conversationDocuments = [];
    conversationStateDocuments = [];
    generatedId = 0;
    consoleInfo = jest.spyOn(console, "info").mockImplementation(() => {});
    (auth as { currentUser: { uid: string } | null }).currentUser = {
      uid: staffId,
    };

    (getTeamsUserIds as jest.Mock).mockResolvedValue(memberIds);
    (getShortUserInfo as jest.Mock).mockImplementation(
      async (userId: string) => ({
        userId,
        name: userId,
        role: userId === staffId ? "team-staff" : "player",
      }),
    );
    (doc as jest.Mock).mockImplementation((...args: unknown[]) => {
      if (args.length === 1) {
        generatedId += 1;
        return { id: `generated-${generatedId}`, path: `Conversations/generated-${generatedId}` };
      }
      return {
        id: String(args[args.length - 1]),
        path: args.slice(1).map(String).join("/"),
      };
    });

    (getDocs as jest.Mock).mockImplementation(async () => ({
      docs: conversationDocuments,
      size: conversationDocuments.length,
    }));
    (runTransaction as jest.Mock).mockImplementation(
      async (_db, callback) => callback(mockTransaction),
    );
    (writeBatch as jest.Mock).mockImplementation(() => {
      const writes: { reference: BatchReference; data: BatchPayload }[] = [];
      return {
        set: jest.fn(
          (reference: BatchReference, data: BatchPayload) => {
            writes.push({ reference, data });
          },
        ),
        commit: jest.fn(async () => {
          for (const { reference, data } of writes) {
            if ("teamId" in data) {
              conversationDocuments.push({
                id: reference.id,
                data: () => data,
              });
            } else {
              conversationStateDocuments.push({
                path: reference.path,
                data: () => data,
              });
            }
          }
        }),
      };
    });
  });

  afterEach(() => {
    consoleInfo.mockRestore();
    jest.clearAllMocks();
  });

  it("creates both channels when neither exists and reloads them", async () => {
    const channels = await fetchOrCreateTeamChannelsForUser(staffId, teamId);

    expect(writeBatch).toHaveBeenCalledTimes(2);
    expect(conversationDocuments.map((document) => document.data().channelKind))
      .toEqual(["team", "admins"]);
    expect(conversationStateDocuments).toEqual(
      expect.arrayContaining([
        {
          path: "Users/staff-1/ConversationStates/generated-1",
          data: expect.any(Function),
        },
        {
          path: "Users/player-1/ConversationStates/generated-1",
          data: expect.any(Function),
        },
        {
          path: "Users/staff-1/ConversationStates/generated-2",
          data: expect.any(Function),
        },
      ]),
    );
    expect(
      conversationStateDocuments.map((document) => document.data().lastReadAt),
    ).toEqual([new Date(0), new Date(0), new Date(0)]);
    expect(channels.teamChannel?.participantIds).toEqual(memberIds);
    expect(channels.adminChannel?.participantIds).toEqual([staffId]);
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it("creates only the missing admin channel", async () => {
    conversationDocuments = [
      conversationDocument("existing-team", memberIds, "team"),
    ];

    const channels = await fetchOrCreateTeamChannelsForUser(staffId, teamId);

    expect(writeBatch).toHaveBeenCalledTimes(1);
    expect(conversationDocuments[1].data().channelKind).toBe("admins");
    expect(channels.teamChannel?.id).toBe("existing-team");
    expect(channels.adminChannel?.participantIds).toEqual([staffId]);
  });

  it("does not create channels that already exist", async () => {
    conversationDocuments = [
      conversationDocument("existing-team", memberIds, "team"),
      conversationDocument("existing-admins", [staffId], "admins"),
    ];

    const channels = await fetchOrCreateTeamChannelsForUser(staffId, teamId);

    expect(writeBatch).not.toHaveBeenCalled();
    expect(getDocs).toHaveBeenCalledTimes(1);
    expect(channels.teamChannel?.id).toBe("existing-team");
    expect(channels.adminChannel?.id).toBe("existing-admins");
  });

  it("creates an Admin channel for a player with all team staff", async () => {
    conversationDocuments = [
      conversationDocument("existing-team", memberIds, "team"),
    ];

    const channels = await fetchOrCreateTeamChannelsForUser(playerId, teamId);

    expect(writeBatch).toHaveBeenCalledTimes(1);
    expect(conversationDocuments[1].data().channelKind).toBe("admins");
    expect(channels.teamChannel?.id).toBe("existing-team");
    expect(channels.adminChannel?.participantIds).toEqual([staffId, playerId]);
    expect(isUserStaff).toHaveBeenCalled();
  });

  it("creates an Admin channel containing only the user when the team has no staff", async () => {
    conversationDocuments = [
      conversationDocument("existing-team", memberIds, "team"),
    ];
    (getShortUserInfo as jest.Mock).mockImplementation(
      async (userId: string) => ({
        userId,
        name: userId,
        role: "player",
      }),
    );

    const channels = await fetchOrCreateTeamChannelsForUser(playerId, teamId);

    expect(channels.adminChannel?.participantIds).toEqual([playerId]);
    expect(conversationDocuments[1].data().channelKind).toBe("admins");
  });

  it("creates read states and notifications only for DM participants", async () => {
    (getTeamsUserIds as jest.Mock).mockResolvedValue([
      ...memberIds,
      "team-member-not-in-chat",
    ]);

    const conversation = await createConversation(
      teamId,
      memberIds,
      "dm",
    );

    expect(conversation.type).toBe("dm");
    expect(conversationStateDocuments).toHaveLength(2);
    expect(
      conversationStateDocuments.map((document) => document.path).sort(),
    ).toEqual([
      `Users/${playerId}/ConversationStates/${conversation.id}`,
      `Users/${staffId}/ConversationStates/${conversation.id}`,
    ]);
    expect(
      conversationStateDocuments.map((document) => document.data().lastReadAt),
    ).toEqual([new Date(0), new Date(0)]);
    expect(createNotification).toHaveBeenCalledTimes(2);
    expect(createNotification).toHaveBeenNthCalledWith(
      1,
      staffId,
      "message",
      "A new conversation has been created!",
      `Conversation ${conversation.id} has just been created for you. Feel free to chat with teammates and get to know everyone!`,
      conversation.id,
      teamId,
      1,
    );
    expect(createNotification).toHaveBeenNthCalledWith(
      2,
      playerId,
      "message",
      "A new conversation has been created!",
      `Conversation ${conversation.id} has just been created for you. Feel free to chat with teammates and get to know everyone!`,
      conversation.id,
      teamId,
      1,
    );
  });

  it("rejects a DM when the same participants already have a conversation in any order", async () => {
    conversationDocuments = [
      {
        id: "existing-dm",
        data: () => ({
          teamId,
          type: "dm",
          participantIds: [playerId, staffId],
          createdAt: new Date(0),
        }),
      },
    ];

    await expect(
      createConversation(teamId, [staffId, playerId], "dm"),
    ).rejects.toBeInstanceOf(DuplicateConversationError);

    expect(writeBatch).not.toHaveBeenCalled();
    expect(createNotification).not.toHaveBeenCalled();
  });
});

describe("getUnreadMessageCount", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTransaction.get.mockReset();
    (auth as { currentUser: { uid: string } | null }).currentUser = {
      uid: staffId,
    };
    (runTransaction as jest.Mock).mockImplementation(
      async (_db, callback) => callback(mockTransaction),
    );
  });

  it("counts messages newer than the user's lastReadAt", async () => {
    const lastReadAt = new Date(2026, 0, 1);
    const before = new Date(2025, 11, 31);
    const equal = new Date(2026, 0, 1);
    const after = new Date(2026, 0, 2);
    const messageDocuments = [
      { ref: { id: "before" } },
      { ref: { id: "equal" } },
      { ref: { id: "after" } },
    ];
    const snapshots = [
      { id: "before", timeSent: before },
      { id: "equal", timeSent: equal },
      { id: "after", timeSent: after },
    ];

    mockTransaction.get
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ participantIds: [staffId, playerId] }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ lastReadAt }),
      });
    for (const snapshot of snapshots) {
      mockTransaction.get.mockResolvedValueOnce({
        id: snapshot.id,
        exists: () => true,
        data: () => ({ timeSent: snapshot.timeSent }),
      });
    }
    (getDocs as jest.Mock).mockResolvedValue({ docs: messageDocuments });

    await expect(getUnreadMessageCount("conversation-1")).resolves.toBe(1);
    expect(runTransaction).toHaveBeenCalledTimes(1);
  });

  it("rejects when signed out", async () => {
    (auth as { currentUser: { uid: string } | null }).currentUser = null;

    await expect(getUnreadMessageCount("conversation-1")).rejects.toThrow(
      "You need to be signed in.",
    );
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects when the user is not a conversation participant", async () => {
    mockTransaction.get.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ participantIds: [playerId] }),
    });

    await expect(getUnreadMessageCount("conversation-1")).rejects.toThrow(
      `User ${staffId} is not a participant in conversation conversation-1.`,
    );
    expect(getDocs).not.toHaveBeenCalled();
  });
});

describe("markConversationRead", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTransaction.get.mockReset();
    mockTransaction.set.mockReset();
    mockTransaction.update.mockReset();
    (auth as { currentUser: { uid: string } | null }).currentUser = {
      uid: staffId,
    };
    (runTransaction as jest.Mock).mockImplementation(
      async (_db, callback) => callback(mockTransaction),
    );
  });

  it("updates the signed-in participant's state with server time", async () => {
    mockTransaction.get
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ participantIds: [staffId, playerId] }),
      })
      .mockResolvedValueOnce({ exists: () => true });

    await expect(markConversationRead("conversation-1")).resolves.toBeUndefined();

    expect(mockTransaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        path: `Users/${staffId}/ConversationStates/conversation-1`,
      }),
      { lastReadAt: serverTimestamp() },
    );
  });

  it("rejects when signed out", async () => {
    (auth as { currentUser: { uid: string } | null }).currentUser = null;

    await expect(markConversationRead("conversation-1")).rejects.toThrow(
      "You need to be signed in.",
    );
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it("rejects when the user is not a conversation participant", async () => {
    mockTransaction.get.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ participantIds: [playerId] }),
    });

    await expect(markConversationRead("conversation-1")).rejects.toThrow(
      `User ${staffId} is not a participant in conversation conversation-1.`,
    );
    expect(mockTransaction.update).not.toHaveBeenCalled();
  });

  it("creates a missing state with server time", async () => {
    mockTransaction.get
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ participantIds: [staffId, playerId] }),
      })
      .mockResolvedValueOnce({ exists: () => false });

    await expect(
      markConversationRead("conversation-1"),
    ).resolves.toBeUndefined();

    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(mockTransaction.set).toHaveBeenCalledWith(
      expect.objectContaining({
        path: `Users/${staffId}/ConversationStates/conversation-1`,
      }),
      { lastReadAt: serverTimestamp() },
    );
    expect(mockTransaction.update).not.toHaveBeenCalled();
  });
});

describe("getUnreadMessageCountForTeam", () => {
  let consoleInfo: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockTransaction.get.mockReset();
    consoleInfo = jest.spyOn(console, "info").mockImplementation(() => {});
    (auth as { currentUser: { uid: string } | null }).currentUser = {
      uid: staffId,
    };
    (runTransaction as jest.Mock).mockImplementation(
      async (_db, callback) => callback(mockTransaction),
    );
    (doc as jest.Mock).mockImplementation((...args: unknown[]) => ({
      path: args.slice(1).map(String).join("/"),
    }));
    (collection as jest.Mock).mockImplementation((...args: unknown[]) => ({
      path: args.slice(1).map(String).join("/"),
    }));
    (where as jest.Mock).mockImplementation(
      (field: string, _operator: string, value: unknown) => ({ field, value }),
    );
    (query as jest.Mock).mockImplementation(
      (source: { path: string }, ...constraints: { field: string; value: unknown }[]) => ({
        source,
        constraints,
      }),
    );

    const makeConversation = (id: string, type: "group" | "dm") => ({
      id,
      data: () => ({
        teamId,
        type,
        participantIds: [staffId],
        createdAt: new Date(0),
      }),
    });
    const groupConversations = [
      makeConversation("group-1", "group"),
      makeConversation("group-2", "group"),
    ];
    const directConversations = [makeConversation("dm-1", "dm")];
    const messageIdsByConversation: Record<string, string[]> = {
      "group-1": ["group-1-message-1", "group-1-message-2"],
      "group-2": ["group-2-message-1"],
      "dm-1": ["dm-1-message-1"],
    };
    const messageTimes = new Map([
      ["group-1-message-1", new Date(2026, 0, 2)],
      ["group-1-message-2", new Date(2026, 0, 3)],
      ["group-2-message-1", new Date(2025, 11, 31)],
      ["dm-1-message-1", new Date(2026, 0, 2)],
    ]);

    (getDocs as jest.Mock).mockImplementation(async (reference: {
      path?: string;
      source?: { path: string };
      constraints?: { field: string; value: unknown }[];
    }) => {
      if (reference.constraints) {
        const type = reference.constraints.find(
          (constraint) => constraint.field === "type",
        )?.value;
        const docs = type === "group" ? groupConversations : directConversations;
        return { docs, size: docs.length };
      }

      const conversationId = reference.path?.split("/")[1];
      const messageIds = messageIdsByConversation[conversationId ?? ""] ?? [];
      return {
        docs: messageIds.map((id) => ({
          id,
          ref: { path: `Conversations/${conversationId}/messages/${id}` },
        })),
      };
    });
    mockTransaction.get.mockImplementation(async (reference: { path: string }) => {
      const pathParts = reference.path.split("/");
      if (pathParts[0] === "Conversations" && pathParts.length === 2) {
        return {
          exists: () => true,
          data: () => ({ participantIds: [staffId] }),
        };
      }
      if (pathParts[0] === "Users") {
        return {
          exists: () => true,
          data: () => ({ lastReadAt: new Date(2026, 0, 1) }),
        };
      }

      const messageId = pathParts[pathParts.length - 1];
      return {
        id: messageId,
        exists: () => true,
        data: () => ({ timeSent: messageTimes.get(messageId) }),
      };
    });
  });

  afterEach(() => {
    consoleInfo.mockRestore();
  });

  it("adds unread counts across group and direct conversations for the team", async () => {
    await expect(getUnreadMessageCountForTeam(teamId)).resolves.toBe(3);
  });

  it("returns unread counts with each displayed conversation's type", async () => {
    await expect(
      getUnreadMessageCountsForConversations([
        { id: "group-1", type: "group" },
        { id: "dm-1", type: "dm" },
      ]),
    ).resolves.toEqual([
      { conversationId: "group-1", type: "group", unread: 2 },
      { conversationId: "dm-1", type: "dm", unread: 1 },
    ]);
  });
});

describe("convertConvListToMessageRowConvList", () => {
  it("preserves participant IDs alongside names that may be duplicated", async () => {
    (getShortUserInfo as jest.Mock).mockImplementation(
      async (userId: string) => ({
        userId,
        name: "Alex Smith",
        role: "player",
      }),
    );
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });

    const rows = await convertConvListToMessageRowConvList([
      {
        id: "dm-1",
        teamId,
        type: "dm",
        participantIds: [staffId, playerId],
        lastMessageAt: null,
        lastMessageSenderId: null,
        lastMessageText: null,
        createdAt: new Date(0),
      },
    ]);

    expect(rows[0].participantIds).toEqual([staffId, playerId]);
    expect(rows[0].participants).toEqual(["Alex Smith", "Alex Smith"]);
  });
});
