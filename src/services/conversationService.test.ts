import { doc, getDocs, setDoc } from "firebase/firestore";
import {
  getShortUserInfo,
  getTeamsUserIds,
  isUserStaff,
} from "@/services/teamService";
import {
  convertConvListToMessageRowConvList,
  fetchOrCreateTeamChannelsForUser,
} from "./conversationService";

jest.mock("@/firebase", () => ({ db: {} }));
jest.mock("firebase/firestore", () => ({
  collection: jest.fn(() => ({})),
  doc: jest.fn(),
  getDocs: jest.fn(),
  limit: jest.fn(),
  orderBy: jest.fn(),
  query: jest.fn(),
  setDoc: jest.fn(),
  where: jest.fn(),
}));
jest.mock("@/services/teamService", () => ({
  firestoreIdVariants: jest.fn((id: string) => [id]),
  getShortUserInfo: jest.fn(),
  getTeamsUserIds: jest.fn(),
  isUserStaff: jest.fn(
    (user: { role: string } | string) =>
      typeof user === "string"
        ? !["player", "contact"].includes(user)
        : !["player", "contact"].includes(user.role),
  ),
}));

type ConversationDocument = {
  id: string;
  data: () => {
    conversationId: string;
    teamId: string;
    type: "group";
    participantIds: string[];
    channelKind?: "admins" | "team";
  };
};

const teamId = "team-1";
const staffId = "staff-1";
const playerId = "player-1";
const memberIds = [staffId, playerId];
let conversationDocuments: ConversationDocument[] = [];
let generatedId = 0;
let consoleInfo: jest.SpyInstance;

function conversationDocument(
  id: string,
  participantIds: string[],
  channelKind?: "admins" | "team",
): ConversationDocument {
  return {
    id: `conversation_${id}`,
    data: () => ({
      conversationId: id,
      teamId,
      type: "group",
      participantIds,
      ...(channelKind ? { channelKind } : {}),
    }),
  };
}

describe("fetchOrCreateTeamChannelsForUser", () => {
  beforeEach(() => {
    conversationDocuments = [];
    generatedId = 0;
    consoleInfo = jest.spyOn(console, "info").mockImplementation(() => {});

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
        return { id: `generated-${generatedId}` };
      }
      return { id: args[2] };
    });

    (getDocs as jest.Mock).mockImplementation(async () => ({
      docs: conversationDocuments,
      size: conversationDocuments.length,
    }));
    (setDoc as jest.Mock).mockImplementation(
      async (
        reference: { id: string },
        data: ConversationDocument["data"] extends () => infer T ? T : never,
      ) => {
        conversationDocuments.push({
          id: reference.id,
          data: () => data,
        });
      },
    );
  });

  afterEach(() => {
    consoleInfo.mockRestore();
    jest.clearAllMocks();
  });

  it("creates both channels when neither exists and reloads them", async () => {
    const channels = await fetchOrCreateTeamChannelsForUser(staffId, teamId);

    expect(setDoc).toHaveBeenCalledTimes(2);
    expect(conversationDocuments.map((document) => document.data().channelKind))
      .toEqual(["team", "admins"]);
    expect(channels.teamChannel?.participantIds).toEqual(memberIds);
    expect(channels.adminChannel?.participantIds).toEqual([staffId]);
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it("creates only the missing admin channel", async () => {
    conversationDocuments = [
      conversationDocument("existing-team", memberIds, "team"),
    ];

    const channels = await fetchOrCreateTeamChannelsForUser(staffId, teamId);

    expect(setDoc).toHaveBeenCalledTimes(1);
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

    expect(setDoc).not.toHaveBeenCalled();
    expect(getDocs).toHaveBeenCalledTimes(1);
    expect(channels.teamChannel?.id).toBe("existing-team");
    expect(channels.adminChannel?.id).toBe("existing-admins");
  });

  it("creates an Admin channel for a player with all team staff", async () => {
    conversationDocuments = [
      conversationDocument("existing-team", memberIds, "team"),
    ];

    const channels = await fetchOrCreateTeamChannelsForUser(playerId, teamId);

    expect(setDoc).toHaveBeenCalledTimes(1);
    expect(conversationDocuments[1].data().channelKind).toBe("admins");
    expect(channels.teamChannel?.id).toBe("existing-team");
    expect(channels.adminChannel?.participantIds).toEqual([staffId, playerId]);
    expect(isUserStaff).toHaveBeenCalled();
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
      },
    ]);

    expect(rows[0].participantIds).toEqual([staffId, playerId]);
    expect(rows[0].participants).toEqual(["Alex Smith", "Alex Smith"]);
  });
});
