import { getDoc, updateDoc } from "firebase/firestore";
import { auth } from "@/firebase";
import { addUserToTeamGroupChats } from "@/services/conversationService";
import { addUserToTeam, getShortUserInfo, isUserStaff } from "@/services/teamService";
import { acceptInvitation } from "./inviteService";

jest.mock("@react-native-async-storage/async-storage", () => ({
  removeItem: jest.fn(),
  setItem: jest.fn(),
  getItem: jest.fn(),
}));
jest.mock("@/firebase", () => ({
  auth: { currentUser: { uid: "staff-1" } },
  db: {},
}));
jest.mock("firebase/firestore", () => ({
  doc: jest.fn((...args: unknown[]) => ({
    id: String(args[args.length - 1]),
  })),
  getDoc: jest.fn(),
  updateDoc: jest.fn(),
}));
jest.mock("@/services/conversationService", () => ({
  addUserToTeamGroupChats: jest.fn(),
}));
jest.mock("@/services/teamService", () => ({
  addUserToTeam: jest.fn(),
  getShortUserInfo: jest.fn(),
  isUserStaff: jest.fn(),
}));

describe("acceptInvitation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (auth as { currentUser: { uid: string } | null }).currentUser = {
      uid: "staff-1",
    };
    (getDoc as jest.Mock).mockResolvedValue({
      id: "invite-1",
      exists: () => true,
      data: () => ({ teamId: "team-1", status: "pending" }),
    });
    (getShortUserInfo as jest.Mock).mockResolvedValue({
      userId: "staff-1",
      role: "team-staff",
    });
    (isUserStaff as jest.Mock).mockReturnValue(true);
    (addUserToTeam as jest.Mock).mockResolvedValue(undefined);
    (addUserToTeamGroupChats as jest.Mock).mockResolvedValue(undefined);
    (updateDoc as jest.Mock).mockResolvedValue(undefined);
  });

  it("awaits team membership before adding staff to the team and admin chats", async () => {
    await expect(acceptInvitation("invite-1")).resolves.toBe("team-1");

    expect(addUserToTeam).toHaveBeenCalledWith(
      "staff-1",
      "team-1",
      "active",
      "invite-1",
    );
    expect(addUserToTeamGroupChats).toHaveBeenCalledWith("staff-1", "team-1");
    expect((addUserToTeam as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
      (addUserToTeamGroupChats as jest.Mock).mock.invocationCallOrder[0],
    );
    expect((updateDoc as jest.Mock).mock.invocationCallOrder[0]).toBeGreaterThan(
      (addUserToTeamGroupChats as jest.Mock).mock.invocationCallOrder[0],
    );
  });

  it("does not add non-staff invitees to staff-only channels", async () => {
    (isUserStaff as jest.Mock).mockReturnValue(false);

    await expect(acceptInvitation("invite-1")).resolves.toBe("team-1");

    expect(addUserToTeamGroupChats).not.toHaveBeenCalled();
  });
});
