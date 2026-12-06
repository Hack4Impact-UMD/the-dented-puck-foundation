import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
  type Transaction,
} from "firebase/firestore";
import Fuse from "fuse.js";
import { auth, db } from "@/firebase";
import type { TeamOption } from "@/components/chats/TeamDropdown";
import {
  Region,
  Role,
  ShortUserInfo,
  Status,
  Team,
  TeamWithId,
  UserToTeam,
  UserToTeamWithId,
} from "@/types";

import { getDistance } from "geolib";

// array of region objects representing a hardcoded mapping of region id's (array indices) onto
// region objects
export const regions: Region[] = [
  {
    regionId: 1,
    city: "Washington",
    state: "DC",
    country: "United States of America",
    lat: 38.907192,
    lon: -77.036873,
  },
  {
    regionId: 2,
    city: "New York",
    state: "NY",
    country: "United States of America",
    lat: 40.712776,
    lon: -74.005974,
  },
  {
    regionId: 3,
    city: "Baltimore",
    state: "MD",
    country: "United States of America",
    lat: 39.290386,
    lon: -76.61219,
  },
  {
    regionId: 4,
    city: "Los Angeles",
    state: "CA",
    country: "United States of America",
    lat: 34.052235,
    lon: -118.243683,
  },
];

// helper function to get region by id (number or string) or by city/state name
export function getRegion(value: unknown): Region | undefined {
  if (value === null || value === undefined) return undefined;
  const num = Number(value);
  if (!Number.isNaN(num) && Number.isFinite(num)) {
    return regions.find((r) => r.regionId === num) ?? regions[num - 1];
  }
  if (typeof value === "string" && value.trim()) {
    const text = value.trim().toLowerCase();
    return regions.find(
      (r) =>
        r.city.toLowerCase() === text ||
        r.state?.toLowerCase() === text ||
        r.country.toLowerCase() === text,
    );
  }
  return undefined;
}

// helper function to get the distance between two regions
// (when given two region id's) rounded to the nearest mile
export function regionRegionDistance(regionId1: unknown, regionId2: unknown): number {
  const r1 = getRegion(regionId1);
  const r2 = getRegion(regionId2);

  if (!r1 || !r2) {
    return 0;
  }

  return Math.round(
    getDistance(
      {
        latitude: r1.lat,
        longitude: r1.lon,
      },
      {
        latitude: r2.lat,
        longitude: r2.lon,
      },
    ) / 1609.344,
  );
}

// helper function to get the distance between a region and a location
// (when given a region id and latitude/longitude coordinates) rounded to the nearest mile
export function locationRegionDistance(
  regionId: unknown,
  lat: number,
  lon: number,
): number {
  const r = getRegion(regionId);

  if (!r || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return 0;
  }

  return Math.round(
    getDistance(
      {
        latitude: r.lat,
        longitude: r.lon,
      },
      {
        latitude: lat,
        longitude: lon,
      },
    ) / 1609.344,
  );
}

export type SearchOrigin =
  | { type: "coordinates"; latitude: number; longitude: number }
  | { type: "region"; regionId: number };

export type TeamWithDistance = {
  team: TeamWithId;
  distanceMiles: number;
};

// get one team by document ID or teamId field
export async function getTeam(teamId: string): Promise<TeamWithId | null> {
  console.info("[teamService] Looking up team.", { teamId });
  if (!teamId) {
    console.info("[teamService] Team lookup skipped for an empty ID.");
    return null;
  }

  const mapTeamData = (id: string, data: Record<string, any>): TeamWithId => ({
    id,
    region: data.reigonId ? String(data.reigonId) : (data.regionId ? String(data.regionId) : String(data.region ?? "")),
    name: data.name ?? "",
    supervisorId: (typeof data.supervisorId === "string" ? data.supervisorId : data.supervisor?.userId) ?? "",
    status: data.status ?? "active",
    wins: data.wins ?? 0,
    losses: data.losses ?? data.loses ?? 0,
  });

  // 1. Direct doc lookup by document ID
  const snapshot = await getDoc(doc(db, "Teams", teamId));
  if (snapshot.exists()) {
    const team = mapTeamData(snapshot.id, snapshot.data());
    console.info("[teamService] Team found by document ID.", {
      requestedTeamId: teamId,
      teamId: team.id,
      name: team.name,
    });
    return team;
  }
  console.info("[teamService] Team document ID lookup missed.", {
    teamId,
  });

  // 2. Fallback: try prefix "team_" if not already present
  if (!teamId.startsWith("team_")) {
    const prefixedSnap = await getDoc(doc(db, "Teams", `team_${teamId}`));
    if (prefixedSnap.exists()) {
      const team = mapTeamData(prefixedSnap.id, prefixedSnap.data());
      console.info("[teamService] Team found by prefixed document ID.", {
        requestedTeamId: teamId,
        teamId: team.id,
        name: team.name,
      });
      return team;
    }
    console.info("[teamService] Prefixed team lookup missed.", {
      teamId,
      prefixedTeamId: `team_${teamId}`,
    });
  }

  // 3. Fallback: query by teamId field (as number or string)
  const numTeamId = Number(teamId);
  const q = Number.isNaN(numTeamId)
    ? query(collection(db, "Teams"), where("teamId", "==", teamId), limit(1))
    : query(collection(db, "Teams"), where("teamId", "in", [teamId, numTeamId]), limit(1));

  const querySnap = await getDocs(q);
  if (!querySnap.empty) {
    const foundDoc = querySnap.docs[0];
    const team = mapTeamData(foundDoc.id, foundDoc.data());
    console.info("[teamService] Team found by teamId field.", {
      requestedTeamId: teamId,
      teamId: team.id,
      name: team.name,
    });
    return team;
  }

  console.info("[teamService] Team lookup returned no result.", {
    teamId,
  });
  return null;
}

// PLACEHOLDER for a team's season information
export function getSeasonLabel(date = new Date()): string {
  const startYear = date.getFullYear();
  return `${startYear}-${startYear + 1}`;
}

function currentUserId() {
  if (!auth.currentUser) throw new Error("You need to be signed in.");
  return auth.currentUser.uid;
}

// Query both string and numeric forms for IDs stored with mixed Firestore types.
// -- Since sometimes IDs can be stored as ints in 
// firestore but are worked wit locally as strings.
export function firestoreIdVariants(id: string): (string | number)[] {
  const numericId = Number(id);
  return id.trim() !== "" && Number.isSafeInteger(numericId)
    ? [id, numericId]
    : [id];
}

// A query rather than a get by ID: the rules let players read their own teamMemberships,
// and a get on a doc that doesn't exist yet is denied instead of returning nothing.
export async function getJoinRequest(
  teamId: string,
): Promise<UserToTeamWithId | null> {
  const snap = await getDocs(
    query(
      collection(db, "UserToTeam"),
      where("userId", "==", currentUserId()),
      where("teamId", "==", teamId),
      limit(1),
    ),
  );
  const found = snap.docs[0];
  return found ? { id: found.id, ...(found.data() as UserToTeam) } : null;
}

// A join request is a UserToTeam doc left "inactive" until the coach approves it.
// The doc ID is `${userId}_${teamId}` because that is how the rules look up teamMemberships.
export async function requestToJoinTeam(
  teamId: string,
): Promise<UserToTeamWithId> {
  const existing = await getJoinRequest(teamId);
  if (existing) return existing;

  const userId = currentUserId();
  const request: UserToTeam = { userId, teamId, status: "inactive" };
  const ref = doc(db, "UserToTeam", `${userId}_${teamId}`);
  await setDoc(ref, request);
  return { id: ref.id, ...request };
}

// Creates a new team in Firestore.
// Populates supervisorId on the team document (does NOT add userId to Teams).
// Also populates the UserToTeam collection with { userId, teamId, status: "active" }.
export async function createTeam(
  teamData: Partial<Team> & Pick<Team, "name" | "region">,
  userId?: string,
): Promise<TeamWithId> {
  const creatorUserId = userId || currentUserId();
  const supervisorId = teamData.supervisorId || creatorUserId;

  const teamDocRef = doc(collection(db, "Teams"));
  const teamId = teamDocRef.id;

  const newTeam: Team = {
    ...teamData,
    name: teamData.name.trim(),
    region: String(teamData.region),
    supervisorId,
    status: teamData.status ?? "active",
    wins: teamData.wins ?? 0,
    losses: teamData.losses ?? 0,
  };

  await setDoc(teamDocRef, {
    ...newTeam,
    teamId,
    regionId: Number(teamData.region) || 1,
    reigonId: Number(teamData.region) || 1,
  });

  // Populate UserToTeam collection: { userId, teamId, status }
  const userToTeamRef = doc(db, "UserToTeam", `${creatorUserId}_${teamId}`);
  const userToTeam: UserToTeam = {
    userId: creatorUserId,
    teamId,
    status: "active",
  };
  await setDoc(userToTeamRef, userToTeam);

  return {
    id: teamId,
    ...newTeam,
  };
}

// Add or update a user's membership in the UserToTeam collection
export async function addUserToTeam(
  userId: string,
  teamId: string,
  status: Status = "active",
): Promise<UserToTeamWithId> {
  const userToTeamRef = doc(db, "UserToTeam", `${userId}_${teamId}`);
  const entry: UserToTeam = {
    userId,
    teamId,
    status,
  };
  await setDoc(userToTeamRef, entry);
  return { id: userToTeamRef.id, ...entry };
}

// Fetch a list of all teams in firestore
export async function fetchAllTeams(): Promise<TeamWithId[]> {
  const startedAt = Date.now();
  console.info("[teamService] Fetching teams from Firestore.");

  try {
    const snapshot = await getDocs(collection(db, "Teams"));
    console.info(
      `[teamService] Firestore returned ${snapshot.size} team documents in ${Date.now() - startedAt}ms.`,
    );
    const teams = snapshot.docs.map((doc) => {
      const data = doc.data();

      return {
        id: doc.id,
        // manually map firestore fields onto Team object fields
        // because they may have different names for the same field
        region: data.reigonId ? String(data.reigonId) : (data.regionId ? String(data.regionId) : String(data.region ?? "")),
        name: data.name ?? "",
        supervisorId: (typeof data.supervisorId === "string" ? data.supervisorId : data.supervisor?.userId) ?? "",
        status: data.status ?? "active",
        wins: data.wins ?? 0,
        losses: data.losses ?? data.loses ?? 0,
      };
    });

    console.info(`[teamService] Mapped ${teams.length} teams from Firestore.`);
    return teams;
  } catch (error) {
    console.error(
      `[teamService] Failed to fetch or map teams after ${Date.now() - startedAt}ms.`,
      error,
    );
    throw error;
  }
}

// creates a Fuse to search a teamlist
// searches by team name and it's region's city name if the city property exists
export function createTeamSearch(teamList: TeamWithId[]) {
  return new Fuse<TeamWithId>(teamList, {
    keys: ["name", {name: "city", getFn: (team) => getRegion(team.region)?.city ?? ""}],
    threshold: 0.3,
    ignoreLocation: true,
  });
}

// search a parameter list of Teams using a parameter Fuse
export function searchTeams(
  fuse: Fuse<TeamWithId>,
  query: string,
): TeamWithId[] {
  return fuse.search(query).map((result) => result.item);
}

// Sort a parameter teams list by proximity to a searchOrigin
// (coordinates or region)
export function sortTeamsByProximity(
  teamList: TeamWithId[],
  origin: SearchOrigin,
): TeamWithDistance[] {
  return teamList
    .map((team) => ({
      team,
      distanceMiles:
        origin.type === "coordinates"
          ? locationRegionDistance(
              team.region,
              origin.latitude,
              origin.longitude,
            )
          : regionRegionDistance(team.region, origin.regionId),
    }))
    .sort((team1, team2) => team1.distanceMiles - team2.distanceMiles);
}

// Fetch a specific user's name and role.
export async function getShortUserInfo(userId: string): Promise<ShortUserInfo> {
  console.info("[teamService] Fetching user profile summary.", { userId });
  const snapshot = await getDoc(doc(db, "Users", userId));
  if (!snapshot.exists()) {
    throw new Error("User document doesn't exist.");
  }
  const data = snapshot.data();
  const firstName =
    typeof data.firstName === "string" ? data.firstName.trim() : "";
  const lastName =
    typeof data.lastName === "string" ? data.lastName.trim() : "";
  const userInfo = {
    name: [firstName, lastName].filter(Boolean).join(" "),
    role: data.role as Role,
    userId: snapshot.id,
  };
  console.info("[teamService] User profile summary fetched.", {
    userId: userInfo.userId,
    role: userInfo.role,
    hasName: Boolean(userInfo.name),
  });
  return userInfo;
}

// Returns a boolean of whether a user belongs to a specific team or not
export async function isUserInTeam(
  userId: string,
  teamId: string,
  transaction?: Transaction,
): Promise<boolean> {
  const snapshots = await Promise.all(
    firestoreIdVariants(teamId).map(async (firestoreTeamId) => {
      const membershipQuery = query(
        collection(db, "UserToTeam"),
        where("userId", "==", userId),
        where("teamId", "==", firestoreTeamId),
        where("status", "==", "active"),
        limit(1),
      );
      const membershipSnapshot = await getDocs(membershipQuery);
      if (!transaction) return !membershipSnapshot.empty;

      // Re-read matching membership documents through the transaction.
      const currentMemberships = await Promise.all(
        membershipSnapshot.docs.map((membership) =>
          transaction.get(membership.ref),
        ),
      );
      return currentMemberships.some((membership) => {
        if (!membership.exists()) return false;
        const data = membership.data();
        return (
          data.userId === userId &&
          data.status === "active" &&
          firestoreIdVariants(teamId).some(
            (variant) => String(variant) === String(data.teamId),
          )
        );
      });
    }),
  );
  return snapshots.some(Boolean);
}

// creates a Fuse to search a ShortUserInfo list
// searches by name of user
export function createShortUserInfoSearch(userList: ShortUserInfo[]) {
  return new Fuse<ShortUserInfo>(userList, {
    keys: ["name"],
    threshold: 0.3,
    ignoreLocation: true,
  });
}

// search a parameter list of ShortUserInfo using a parameter Fuse
export function searchShortUserInfoList(
  fuse: Fuse<ShortUserInfo>,
  query: string,
): ShortUserInfo[] {
  return fuse.search(query).map((result) => result.item);
}

// Fetch the id's of the active teams that a user belongs to.
export async function getUsersTeams(userId: string): Promise<string[]> {
  console.info("[teamService] Fetching active team memberships.", { userId });
  const snapshot = await getDocs(
    query(
      collection(db, "UserToTeam"),
      where("userId", "==", userId),
      where("status", "==", "active"),
    ),
  );
  const teamIds = snapshot.docs.map((teamMembership) =>
    String(teamMembership.data().teamId),
  );
  console.info("[teamService] Active team memberships fetched.", {
    userId,
    membershipCount: snapshot.size,
    teamIds,
  });
  return teamIds;
}

// Fetch the id's of the active members of a specific team
export async function getTeamsUserIds(teamId: string): Promise<string[]> {
  const teamIdVariants = firestoreIdVariants(teamId);
  console.info("[teamService] Fetching active team members.", {
    teamId,
    teamIdVariants,
  });
  const snapshots = await Promise.all(
    teamIdVariants.map(async (firestoreTeamId) => {
      const snapshot = await getDocs(
        query(
          collection(db, "UserToTeam"),
          where("teamId", "==", firestoreTeamId),
          where("status", "==", "active"),
        ),
      );
      console.info("[teamService] Team membership query completed.", {
        teamId,
        firestoreTeamId,
        membershipCount: snapshot.size,
      });
      return snapshot;
    }),
  );
  const userIds = [
    ...new Set(
      snapshots.flatMap((snapshot) =>
        snapshot.docs.map((teamMembership) =>
          String(teamMembership.data().userId),
        ),
      ),
    ),
  ];
  console.info("[teamService] Active team members fetched.", {
    teamId,
    memberCount: userIds.length,
    userIds,
  });
  return userIds;
}

// Fetch and sort teams into options for the chat team dropdown.
// Temporarily randomize unread count until we implement it for conversations
export async function fetchTeamOptions(
  teamIds: string[],
  role: Role,
): Promise<TeamOption[]> {
  console.info("[teamService] Building chat team options.", {
    teamIds,
    role,
  });
  const options = await Promise.all(
    teamIds.map(async (teamId) => {
      const [team, memberIds] = await Promise.all([
        getTeam(teamId),
        getTeamsUserIds(teamId),
      ]);
      if (!team) {
        throw new Error(`Team ${teamId} was not found.`);
      }

      return {
        teamId: String(teamId),
        name: team.name,
        role,
        memberCount: memberIds.length,
        unread: Math.floor(Math.random() * 3),
      };
    }),
  );

  const sortedOptions = options
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((option, index) => ({ ...option, id: String(index + 1) }));
  console.info("[teamService] Chat team options built.", {
    optionCount: sortedOptions.length,
    options: sortedOptions,
  });
  return sortedOptions;
}

// Fetch a team object based on its team ID
export async function fetchTeam(teamId: string): Promise<TeamWithId> {
  const snapshot = await getDoc(doc(db, "Teams", `team_${teamId}`));
  if (!snapshot.exists()) {
    throw new Error(`Team document team_${teamId} doesn't exist.`);
  }

  const data = snapshot.data();
  return {
    id: data.teamId.toString(),
    region: data.reigonId.toString(),
    name: data.name,
    supervisorId: data.supervisor.userId.toString(),
    status: data.status,
    wins: data.wins,
    losses: data.loses,
  };
}

// Helper function that inputs a user or user role directly
// and outputs a boolean representing if the user is a staff user
export function isUserStaff(user: ShortUserInfo | Role): boolean {
  let userId;
  if (typeof user === "string") {
    userId = user;
  } else {
    userId = user.role;
  }
  return !(userId === "player" || userId === "contact");
}

export type RegionTeam = Pick<
  TeamWithId,
  "id" | "name" | "wins" | "losses" | "ageRange"
> & {
  regionId: number;
};

// get active teams in one region, best record first (most wins, then fewest losses).
// Every team in a region is the same distance away (teams only store a region), so
// "closest first" can't separate them yet; record is the tiebreak until teams have coordinates.
export async function getTeamsInRegion(regionId: number): Promise<RegionTeam[]> {
  // The region field is spelled both ways in the data.
  const snapshots = await Promise.all(
    ["regionId", "reigonId"].map((field) =>
      getDocs(query(collection(db, "Teams"), where(field, "==", regionId))),
    ),
  );

  const teams = new Map<string, RegionTeam>();
  for (const snapshot of snapshots) {
    for (const teamDoc of snapshot.docs) {
      const data = teamDoc.data();
      // Skip inactive teams and records without a name (the card shows the name and its initials).
      if (data.status !== "active" || typeof data.name !== "string" || !data.name.trim()) continue;
      teams.set(teamDoc.id, {
        id: teamDoc.id,
        name: data.name.trim(),
        ageRange: typeof data.ageRange === "string" && data.ageRange.trim() ? data.ageRange.trim() : undefined,
        regionId,
        wins: data.wins ?? 0,
        losses: data.losses ?? data.loses ?? 0,
      });
    }
  }

  return [...teams.values()].sort(
    (a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name),
  );
}
