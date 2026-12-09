import {
  type ComponentRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Ionicons } from "@react-native-vector-icons/ionicons";
import NewMessageIcon from "@/assets/icons/new_message.svg";

import {
  router,
  useFocusEffect,
  useLocalSearchParams,
  useRootNavigationState,
} from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { waitForPendingWrites } from "firebase/firestore";

import TeamDropdown, { type TeamOption } from "@/components/chats/TeamDropdown";
import MessageRow, {
  type MessageRowConversation,
} from "@/components/chats/MessageRow";
import { formatChatTime } from "@/utils/formatChatTime";
import { openChannel, openDirectMessage } from "@/utils/chatNavigation";
import type { Channel, Role, ShortUserInfo } from "@/types";
import { getProfile } from "@/services/profileService";
import { auth, db } from "@/firebase";
import { withTimeout } from "@/utils/withTimeout";
import {
  getShortUserInfo,
  fetchTeamOptions,
  getUsersTeams,
  isUserStaff,
} from "@/services/teamService";
import { subscribeToLatestMessage } from "@/services/messageService";
import {
  convertConvListToMessageRowConvList,
  convertUserChannelsToChannels,
  fetchOrCreateTeamChannelsForUser,
  fetchConversationsForUserAndTeam,
  getUnreadMessageCount,
  getUnreadMessageCountsForConversations,
  getUnreadMessageCountForTeam,
  subscribeToConversationsForUserAndTeam,
  type ConversationUnreadCount,
} from "@/services/conversationService";

// PLACEHOLDER until chats are fetched
const LOADING = false;
const EMPTY_CHANNELS: Channel[] = [];
const EMPTY_CONVERSATIONS: MessageRowConversation[] = [];

// Retry a failed profile load once before showing the error.
const CHAT_QUERY_RETRIES = 1;

// A Firestore read that hasn't answered by now is treated as hung, so the
// screen shows an error (and retries) instead of "Loading..." forever.
const PROFILE_LOAD_TIMEOUT_MS = 15_000;

// newest conversation first
const byMostRecent = (a: { updatedAt: number }, b: { updatedAt: number }) =>
  b.updatedAt - a.updatedAt;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getTeamIdFromRouteParams(params: unknown): string | undefined {
  if (!isRecord(params)) return undefined;
  const value = params.teamId;
  if (typeof value === "string") return value;
  return Array.isArray(value) && typeof value[0] === "string"
    ? value[0]
    : undefined;
}

function findMostRecentChatsTeamId(
  navigationState: unknown,
  insideChatsStack = false,
): string | undefined {
  if (!isRecord(navigationState) || !Array.isArray(navigationState.routes)) {
    return undefined;
  }

  for (const route of [...navigationState.routes].reverse()) {
    if (!isRecord(route)) continue;
    const name = typeof route.name === "string" ? route.name : "";
    const isChatsStack =
      insideChatsStack || name === "chats" || name.endsWith("/chats");
    const isChatsIndex =
      (insideChatsStack && name === "index") ||
      name === "chats/index" ||
      name.endsWith("/chats/index");

    if (isChatsIndex) {
      const teamId = getTeamIdFromRouteParams(route.params);
      if (teamId) return teamId;
    }

    const nestedTeamId = findMostRecentChatsTeamId(route.state, isChatsStack);
    if (nestedTeamId) return nestedTeamId;
  }

  return undefined;
}

// Preserve list-item references when a snapshot does not change visible row data.
function sameMessageRow(
  previous: MessageRowConversation,
  next: MessageRowConversation,
) {
  return (
    previous.participantIds === next.participantIds &&
    previous.participants === next.participants &&
    previous.isStaff === next.isStaff &&
    previous.hasMessage === next.hasMessage &&
    previous.lastSender === next.lastSender &&
    previous.lastMessage === next.lastMessage &&
    previous.updatedAt === next.updatedAt &&
    previous.unread === next.unread
  );
}

type Section = "channels" | "messages";

// unread messages icon (yellow circle with black number)
function UnreadMessagesIcon({ count }: { count: number }) {
  return (
    <View className="min-h-7 min-w-7 items-center justify-center rounded-full bg-brand px-2">
      <Text className="font-sans-bold text-[18px] leading-[26px] text-on-brand">
        {count}
      </Text>
    </View>
  );
}

// channel card for "Admins" and "Team"
function ChannelCard({
  channel,
  onPress,
}: {
  channel: Channel;
  onPress: () => void;
}) {
  const time = channel.hasMessage
    ? formatChatTime(channel.updatedAt)
    : null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        `${channel.name} channel. ` +
        (channel.hasMessage
          ? `Last message from ${channel.lastSender} at ${time}: ${channel.lastMessage}`
          : "") +
        (channel.unread > 0 ? `. ${channel.unread} unread` : "")
      }
      onPress={onPress}
      className="w-full flex-row items-start gap-3.5 rounded-lg bg-[#2E2E2E] p-4 active:opacity-80"
    >
      {/* channel icon */}
      <View className="h-[52px] w-[52px] items-center justify-center rounded-lg bg-brand">
        <Text className="font-sans text-[28px] leading-[30px] text-on-brand">
          #
        </Text>
      </View>

      <View className="min-w-0 flex-1 gap-0.5">
        {/* channel header */}
        <View className="flex-row items-baseline justify-between gap-3">
          <Text
            numberOfLines={1}
            className="flex-1 font-sans-bold text-[21px] leading-[30px] text-white"
          >
            {channel.name}
          </Text>
          {time && (
            <Text className="font-sans text-[18px] leading-[26px] text-ink-muted-dark">
              {time}
            </Text>
          )}
        </View>

        {/* channel details */}
        {(channel.hasMessage || channel.unread > 0) && (
          <View className="flex-row items-center gap-2 pt-0.5">
            {channel.hasMessage && (
              <Text
                numberOfLines={2}
                className="flex-1 font-sans text-[18px] leading-[26px] text-white"
              >
                <Text className="font-sans-bold">{channel.lastSender}:</Text>{" "}
                {channel.lastMessage}
              </Text>
            )}
            {channel.unread > 0 && (
              <UnreadMessagesIcon count={channel.unread} />
            )}
          </View>
        )}
      </View>
    </Pressable>
  );
}

// header to switch between "Channels" or "Messages" tabs
function SectionTab({
  label,
  active,
  unread,
  onPress,
}: {
  label: string;
  active: boolean;
  unread?: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={
        unread
          ? `${label}, ${unread} unread ${unread === 1 ? "message" : "messages"}`
          : label
      }
      onPress={onPress}
      className={`min-h-[52px] flex-1 flex-row items-center justify-center gap-2 border-b-4 ${
        active ? "border-brand" : "border-transparent"
      }`}
    >
      <Text
        className={`text-[18px] leading-[26px] ${
          active ? "font-sans-bold text-white" : "font-sans text-ink-muted-dark"
        }`}
      >
        {label}
      </Text>
      {!!unread && <UnreadMessagesIcon count={unread} />}
    </Pressable>
  );
}

// channels tab when the user isn't on any team
function NoTeamState() {
  return (
    <ScrollView contentContainerClassName="grow items-center justify-center p-5">
      <Text
        accessibilityRole="header"
        className="text-center font-sans-bold text-[26px] leading-[34px] text-white"
      >
        You haven’t joined a team yet
      </Text>
      <Text className="max-w-[340px] py-3 text-center font-sans text-[18px] leading-[26px] text-[#D9D9D9]">
        When you join a team, your team chat will show up here. You can message
        your coach and teammates.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/tabs/teams/find")}
        className="min-h-14 w-full items-center justify-center rounded bg-brand px-1.5 active:opacity-80"
      >
        <Text className="text-center font-sans-bold text-[20px] text-on-brand">
          Find a team
        </Text>
      </Pressable>
    </ScrollView>
  );
}

function FetchErrorState({
  title,
  error,
}: {
  title: string;
  error: unknown;
}) {
  return (
    <View
      accessibilityRole="alert"
      className="flex-1 items-center justify-center gap-2 px-5"
    >
      <Text className="text-center font-sans-bold text-[20px] text-white">
        {title}
      </Text>
      <Text className="text-center font-sans text-[18px] text-ink-muted-dark">
        {error instanceof Error ? error.message : "An unexpected error occurred."}
      </Text>
    </View>
  );
}

// chat screen
export default function ChatsScreen() {
  const queryClient = useQueryClient();
  const navigationState = useRootNavigationState();
  const recentChatTeamId = useMemo(
    () => findMostRecentChatsTeamId(navigationState),
    [navigationState],
  );
  const { teamId: teamIdParam } = useLocalSearchParams<{
    teamId?: string | string[];
  }>();
  const routeTeamId = Array.isArray(teamIdParam)
    ? teamIdParam[0]
    : teamIdParam;
  const [section, setSection] = useState<Section>("channels");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const pendingTeamId = useRef<string | null>(null);

  const headerRef = useRef<ComponentRef<typeof View>>(null);
  const [headerBottom, setHeaderBottom] = useState(0);

  const [liveErrorState, setLiveErrorState] = useState<{
    contextKey: string;
    source: "conversations" | "latest-write-barrier" | `latest:${string}`;
    error: Error;
  } | null>(null);

  const uid = auth.currentUser?.uid;

  useEffect(() => {
    if (!uid) {
      router.replace("/auth/login");
    }
  }, [uid]);

  const {
    data: profile = null,
    isLoading: isProfileLoading,
    isError: isProfileError,
    error: profileError,
  } = useQuery<{ userId: string; role: Role }>({
    queryKey: ["chatProfile", uid],
    enabled: uid !== undefined,
    retry: CHAT_QUERY_RETRIES,
    queryFn: async () => {
      if (!uid) {
        throw new Error("You need to sign in to see chats.");
      }
      const userProfile = await withTimeout(
        getProfile(uid),
        PROFILE_LOAD_TIMEOUT_MS,
        "Couldn't reach the server. Check your connection and try again.",
      );
      if (!userProfile.role) {
        throw new Error("Your Firestore profile is missing a role.");
      }
      return { userId: uid, role: userProfile.role };
    },
  });

  const {
    data: teamOptions = [],
    isLoading: isTeamsLoading,
    isError: isTeamsError,
    error: teamsError,
  } = useQuery<Omit<TeamOption, "unread">[]>({
    queryKey: ["chatTeams", profile?.userId],
    enabled: profile !== null,
    queryFn: async () => {
      if (!profile) {
        throw new Error("User profile is not available.");
      }

      const teamIds = await getUsersTeams(profile.userId);
      return fetchTeamOptions(teamIds, profile.role);
    },
  });

  const team =
    teamOptions.find((option) => option.teamId === routeTeamId) ??
    teamOptions.find((option) => option.teamId === recentChatTeamId) ??
    teamOptions[0];

  const {
    data: conversationsData,
    isLoading: isConvLoading,
    isError: isConvError,
    error: conversationsError,
  } = useQuery<MessageRowConversation[]>({
    queryKey: ["chatConversations", profile?.userId, team?.teamId],
    enabled: profile !== null && team !== undefined,
    queryFn: async () => {
      if (!profile || !team) {
        throw new Error("User profile and selected team are required.");
      }

      const conversationList = await fetchConversationsForUserAndTeam(
        profile.userId,
        team.teamId,
        "dm",
      );
      return convertConvListToMessageRowConvList(conversationList);
    },
  });
  const conversations = conversationsData ?? EMPTY_CONVERSATIONS;

  useFocusEffect(
    useCallback(() => {
      for (const key of [
        "chatTeams",
        "chatChannels",
        "chatConversations",
        "chatUnreadCounts",
        "chatOtherTeamUnreadCounts",
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    }, [queryClient]),
  );

  const {
    data: channelsData,
    isLoading: isChannelsLoading,
    isError: isChannelsError,
    error: channelsError,
  } = useQuery<Channel[]>({
    queryKey: ["chatChannels", profile?.userId, team?.teamId],
    enabled: profile !== null && team !== undefined,
    queryFn: async () => {
      if (!profile || !team) {
        throw new Error("User profile and selected team are required.");
      }

      const userChannels = await fetchOrCreateTeamChannelsForUser(
        profile.userId,
        team.teamId,
      );
      return (await convertUserChannelsToChannels(userChannels)).sort(
        byMostRecent,
      );
    },
  });
  const channels = channelsData ?? EMPTY_CHANNELS;
  const liveContextKey = `${profile?.userId ?? ""}:${team?.teamId ?? ""}`;
  const liveError =
    liveErrorState?.contextKey === liveContextKey
      ? liveErrorState.error
      : null;

  const displayedConversationRefs = useMemo(
    () => [
      ...channels.map(({ conversationId }) => ({
        id: conversationId,
        type: "group" as const,
      })),
      ...conversations.map(({ id }) => ({ id, type: "dm" as const })),
    ],
    [channels, conversations],
  );
  const conversationRefsKey = JSON.stringify(
    [...displayedConversationRefs].sort(
      (a, b) => a.id.localeCompare(b.id) || a.type.localeCompare(b.type),
    ),
  );
  const hasLoadedConversationLists =
    channelsData !== undefined && conversationsData !== undefined;
  const {
    data: unreadConversationCounts = [],
    isLoading: isUnreadCountsLoading,
    isError: isUnreadCountsError,
    error: unreadCountsError,
  } = useQuery<ConversationUnreadCount[]>({
    queryKey: [
      "chatUnreadCounts",
      profile?.userId,
      team?.teamId,
      conversationRefsKey,
    ],
    enabled:
      profile !== null &&
      team !== undefined &&
      channelsData !== undefined &&
      conversationsData !== undefined,
    queryFn: () =>
      getUnreadMessageCountsForConversations(displayedConversationRefs),
  });

  const {
    data: otherTeamUnreadCounts = [],
    isLoading: isOtherTeamUnreadLoading,
    isError: isOtherTeamUnreadError,
    error: otherTeamUnreadError,
  } = useQuery<{ teamId: string; unread: number }[]>({
    queryKey: [
      "chatOtherTeamUnreadCounts",
      profile?.userId,
      team?.teamId,
      teamOptions.map(({ teamId }) => teamId),
    ],
    enabled: profile !== null && team !== undefined && !isTeamsLoading,
    queryFn: async () => {
      if (!team) {
        throw new Error("A selected team is required.");
      }

      return Promise.all(
        teamOptions
          .filter((option) => option.teamId !== team.teamId)
          .map(async (option) => ({
            teamId: option.teamId,
            unread: await getUnreadMessageCountForTeam(option.teamId),
          })),
      );
    },
  });

  const unreadByConversationId = new Map(
    unreadConversationCounts.map(({ conversationId, unread }) => [
      conversationId,
      unread,
    ]),
  );
  const displayedChannels = channels.map((channel) => ({
    ...channel,
    unread: unreadByConversationId.get(channel.conversationId) ?? 0,
  }));
  const displayedConversations = conversations.map((conversation) => ({
    ...conversation,
    unread: unreadByConversationId.get(conversation.id) ?? 0,
  }));
  const channelUnreadCount = unreadConversationCounts
    .filter(({ type }) => type === "group")
    .reduce((total, { unread }) => total + unread, 0);
  const messageUnreadCount = unreadConversationCounts
    .filter(({ type }) => type === "dm")
    .reduce((total, { unread }) => total + unread, 0);
  const selectedTeamUnreadCount = unreadConversationCounts.reduce(
    (total, { unread }) => total + unread,
    0,
  );
  const otherTeamUnreadById = new Map(
    otherTeamUnreadCounts.map(({ teamId, unread }) => [teamId, unread]),
  );
  const teams: TeamOption[] = teamOptions.map((option) => ({
    ...option,
    unread:
      option.teamId === team?.teamId
        ? selectedTeamUnreadCount
        : (otherTeamUnreadById.get(option.teamId) ?? 0),
  }));

  // Restore a prior Chats route first; use unread counts only when history has no valid team.
  useEffect(() => {
    const urlTeam = teamOptions.find((option) => option.teamId === routeTeamId);
    if (urlTeam) {
      pendingTeamId.current = null;
      return;
    }

    if (pendingTeamId.current !== null) return;

    const recentTeam = teamOptions.find(
      (option) => option.teamId === recentChatTeamId,
    );
    if (recentTeam) {
      pendingTeamId.current = recentTeam.teamId;
      router.setParams({ teamId: recentTeam.teamId });
      return;
    }

    if (
      teamOptions.length === 0 ||
      isTeamsLoading ||
      isTeamsError ||
      isConvLoading ||
      isConvError ||
      isChannelsLoading ||
      isChannelsError ||
      isUnreadCountsLoading ||
      isOtherTeamUnreadLoading ||
      isUnreadCountsError ||
      isOtherTeamUnreadError
    ) {
      return;
    }

    const mostUnreadTeam = teams.reduce<TeamOption | undefined>(
      (mostUnread, option) =>
        !mostUnread || option.unread > mostUnread.unread ? option : mostUnread,
      undefined,
    );
    if (!mostUnreadTeam) return;

    pendingTeamId.current = mostUnreadTeam.teamId;
    router.setParams({ teamId: mostUnreadTeam.teamId });
  }, [
    isChannelsError,
    isChannelsLoading,
    isConvError,
    isConvLoading,
    isOtherTeamUnreadError,
    isOtherTeamUnreadLoading,
    isTeamsError,
    isTeamsLoading,
    isUnreadCountsError,
    isUnreadCountsLoading,
    recentChatTeamId,
    routeTeamId,
    teamOptions,
    teams,
  ]);

  // Keep the DM list in sync with conversation metadata without replacing unchanged rows.
  useEffect(() => {
    if (!profile || !team) return;

    let active = true;
    let updateSequence = 0;
    const userProfiles = new Map<string, ShortUserInfo>();
    const getCachedUserProfile = async (userId: string) => {
      const cachedProfile = userProfiles.get(userId);
      if (cachedProfile) return cachedProfile;
      const userProfile = await getShortUserInfo(userId);
      userProfiles.set(userId, userProfile);
      return userProfile;
    };
    const unsubscribe = subscribeToConversationsForUserAndTeam(
      profile.userId,
      team.teamId,
      "dm",
      async (conversationList) => {
        const sequence = ++updateSequence;
        try {
          const previousRows = new Map(
            (
              queryClient.getQueryData<MessageRowConversation[]>([
                "chatConversations",
                profile.userId,
                team.teamId,
              ]) ?? []
            ).map((row) => [row.id, row]),
          );
          const rows = await Promise.all(
            conversationList.map(async (conversation) => {
              const previous = previousRows.get(conversation.id);
              let participantIds = previous?.participantIds;
              let participants = previous?.participants;
              if (!participantIds || !participants) {
                const participantProfiles = (
                  await Promise.all(
                    conversation.participantIds.map(getCachedUserProfile),
                  )
                ).sort((a, b) => a.name.localeCompare(b.name));
                participantIds = participantProfiles.map(
                  (participant) => participant.userId,
                );
                participants = participantProfiles.map(
                  (participant) => participant.name,
                );
              }
              const sender = conversation.lastMessageSenderId
                ? await getCachedUserProfile(
                    conversation.lastMessageSenderId,
                  )
                : null;

              const row = {
                id: conversation.id,
                participantIds,
                participants,
                isStaff: sender ? isUserStaff(sender) : false,
                hasMessage:
                  conversation.lastMessageAt !== null &&
                  conversation.lastMessageSenderId !== null,
                lastSender: sender?.name ?? "",
                lastMessage: conversation.lastMessageText ?? "",
                updatedAt: conversation.lastMessageAt?.getTime() ?? 0,
                unread: previous?.unread ?? 0,
              };
              return previous && sameMessageRow(previous, row)
                ? previous
                : row;
            }),
          );
          if (active && sequence === updateSequence) {
            setLiveErrorState((current) =>
              current?.contextKey === liveContextKey &&
              current.source === "conversations"
                ? null
                : current,
            );
            const sortedRows = rows.sort(byMostRecent);
            const currentRows = queryClient.getQueryData<
              MessageRowConversation[]
            >(["chatConversations", profile.userId, team.teamId]);
            if (
              currentRows?.length !== sortedRows.length ||
              !currentRows?.every((row, index) => row === sortedRows[index])
            ) {
              queryClient.setQueryData(
                ["chatConversations", profile.userId, team.teamId],
                sortedRows,
              );
            }
          }
        } catch (error) {
          if (!active) return;
          const listenerError =
            error instanceof Error
              ? error
              : new Error("Unable to process conversation updates.");
          console.error("Chat conversation update failed:", listenerError);
          setLiveErrorState({
            contextKey: liveContextKey,
            source: "conversations",
            error: listenerError,
          });
        }
      },
      (error) => {
        if (!active) return;
        console.error("Chat conversation listener failed:", error);
        setLiveErrorState({
          contextKey: liveContextKey,
          source: "conversations",
          error,
        });
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [liveContextKey, profile, queryClient, team]);

  // Subscribe to each visible conversation so previews and unread counts update independently.
  useEffect(() => {
    if (!profile || !team || !hasLoadedConversationLists) return;

    let active = true;
    const unsubscribes: (() => void)[] = [];
    const refs = JSON.parse(conversationRefsKey) as {
      id: string;
      type: "dm" | "group";
    }[];
    const unreadCountsQueryKey = [
      "chatUnreadCounts",
      profile.userId,
      team.teamId,
      conversationRefsKey,
    ] as const;

    const subscribeToConversation = ({
      id,
      type,
    }: (typeof refs)[number]) => {
      let isInitialSnapshot = true;
      let updateSequence = 0;
      const unsubscribe = subscribeToLatestMessage(
        id,
        async (message) => {
          const sequence = ++updateSequence;
          try {
            const sender = message
              ? await getShortUserInfo(message.senderId)
              : null;
            if (!active || sequence !== updateSequence) return;

            setLiveErrorState((current) =>
              current?.contextKey === liveContextKey &&
              current.source === `latest:${id}`
                ? null
                : current,
            );

            if (type === "dm") {
              queryClient.setQueryData<MessageRowConversation[]>(
                ["chatConversations", profile.userId, team.teamId],
                (rows) =>
                  rows
                    ?.map((row) =>
                      row.id === id
                        ? {
                            ...row,
                            isStaff: sender ? isUserStaff(sender) : false,
                            hasMessage: message !== null,
                            lastSender: sender?.name ?? "",
                            lastMessage: message?.text ?? "",
                            updatedAt: message?.timeSent.getTime() ?? 0,
                          }
                        : row,
                    )
                    .sort(byMostRecent),
              );
            } else {
              queryClient.setQueryData<Channel[]>(
                ["chatChannels", profile.userId, team.teamId],
                (rows) =>
                  rows
                    ?.map((channel) =>
                      channel.conversationId === id
                        ? {
                            ...channel,
                            hasMessage: message !== null,
                            lastSender: sender?.name ?? "",
                            lastMessage: message?.text ?? "",
                            updatedAt: message?.timeSent.getTime() ?? 0,
                          }
                        : channel,
                    )
                    .sort(byMostRecent),
              );
            }

            if (!isInitialSnapshot) {
              const unread = await getUnreadMessageCount(id);
              if (!active || sequence !== updateSequence) return;
              const currentCounts =
                queryClient.getQueryData<ConversationUnreadCount[]>(
                  unreadCountsQueryKey,
                );
              if (currentCounts) {
                const nextCounts = currentCounts.map((count) =>
                  count.conversationId === id ? { ...count, unread } : count,
                );
                if (
                  nextCounts.some(
                    (count, index) => count !== currentCounts[index],
                  )
                ) {
                  queryClient.setQueryData(
                    unreadCountsQueryKey,
                    nextCounts,
                  );
                }
              } else {
                void queryClient.invalidateQueries({
                  queryKey: unreadCountsQueryKey,
                });
              }
            }
            isInitialSnapshot = false;
          } catch (error) {
            if (!active) return;
            const listenerError =
              error instanceof Error
                ? error
                : new Error("Unable to process latest-message updates.");
            console.error("Latest-message listener failed:", id, listenerError);
            setLiveErrorState({
              contextKey: liveContextKey,
              source: `latest:${id}`,
              error: listenerError,
            });
          }
        },
        (error) => {
          if (!active) return;
          console.error("Latest-message listener failed:", id, error);
          setLiveErrorState({
            contextKey: liveContextKey,
            source: `latest:${id}`,
            error,
          });
        },
      );
      unsubscribes.push(unsubscribe);
    };

    // The conversation list can expose local writes before the server commits
    // them; wait so message rules can read the committed parent document.
    void waitForPendingWrites(db)
      .then(() => {
        if (!active) return;
        setLiveErrorState((current) =>
          current?.contextKey === liveContextKey &&
          current.source === "latest-write-barrier"
            ? null
            : current,
        );
        refs.forEach(subscribeToConversation);
      })
      .catch((error: unknown) => {
        if (!active) return;
        const listenerError =
          error instanceof Error
            ? error
            : new Error("Unable to wait for Firestore writes to complete.");
        console.error(
          "Unable to start latest-message listeners after Firestore writes:",
          listenerError,
        );
        setLiveErrorState({
          contextKey: liveContextKey,
          source: "latest-write-barrier",
          error: listenerError,
        });
      });

    return () => {
      active = false;
      unsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [
    conversationRefsKey,
    hasLoadedConversationLists,
    liveContextKey,
    profile,
    queryClient,
    team,
  ]);

  // Surface background query failures in the console for easier diagnosis.
  useEffect(() => {
    if (isProfileError && profileError) {
      console.error("Chat profile query failed:", profileError);
    }
  }, [isProfileError, profileError]);

  useEffect(() => {
    if (isTeamsError && teamsError) {
      console.error("Chat teams query failed:", teamsError);
    }
  }, [isTeamsError, teamsError]);

  useEffect(() => {
    if (isConvError && conversationsError) {
      console.error("Chat conversations query failed:", conversationsError);
    }
  }, [isConvError, conversationsError]);

  useEffect(() => {
    if (isChannelsError && channelsError) {
      console.error("Chat channels query failed:", channelsError);
    }
  }, [isChannelsError, channelsError]);

  useEffect(() => {
    if (isUnreadCountsError && unreadCountsError) {
      console.error("Chat unread counts query failed:", unreadCountsError);
    }
  }, [isUnreadCountsError, unreadCountsError]);

  useEffect(() => {
    if (isOtherTeamUnreadError && otherTeamUnreadError) {
      console.error(
        "Other team unread counts query failed:",
        otherTeamUnreadError,
      );
    }
  }, [isOtherTeamUnreadError, otherTeamUnreadError]);

  const isPageLoading =
    isProfileLoading ||
    isTeamsLoading ||
    isConvLoading ||
    isChannelsLoading ||
    isUnreadCountsLoading ||
    isOtherTeamUnreadLoading;
  const isTeamSelectionPending =
    teamOptions.length > 0 &&
    !teamOptions.some((option) => option.teamId === routeTeamId) &&
    !teamOptions.some((option) => option.teamId === recentChatTeamId) &&
    !isTeamsError &&
    !isConvError &&
    !isChannelsError &&
    !isUnreadCountsError &&
    !isOtherTeamUnreadError;

  const emptyState = (message: string) =>
    LOADING ? (
      <ActivityIndicator
        accessibilityLabel="Loading chats"
        color="#FFD101"
        size="large"
        className="pt-10"
      />
    ) : (
      <Text className="pt-10 text-center font-sans text-[18px] leading-[26px] text-ink-muted-dark">
        {message}
      </Text>
    );

  const openSwitcher = () => {
    headerRef.current?.measureInWindow((_x, y, _w, h) => {
      setHeaderBottom(y + h);
      setDropdownOpen(true);
    });
  };

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-black">
      {/* header */}
      <View
        ref={headerRef}
        className="flex-row items-center justify-between pb-1 pl-6 pr-3 pt-5"
      >
        {team ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${dropdownOpen ? "Close" : "Switch"} team. Current team: ${team.name}`}
            accessibilityState={{ expanded: dropdownOpen }}
            onPress={dropdownOpen ? () => setDropdownOpen(false) : openSwitcher}
            className="min-h-12 shrink flex-row items-center gap-1.5"
          >
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              className="shrink font-sans-bold text-[26px] leading-[34px] text-white"
            >
              {team.name}
            </Text>
            <Ionicons
              name={dropdownOpen ? "chevron-up" : "chevron-down"}
              size={24}
              color="#FFFFFF"
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </Pressable>
        ) : (
          // not on a team: plain title, no team switcher
          <View className="min-h-12 shrink justify-center">
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              className="font-sans-bold text-[26px] leading-[34px] text-white"
            >
              My chat
            </Text>
          </View>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Notification settings"
          className="h-12 w-12 items-center justify-center rounded-lg"
        >
          <Ionicons name="settings-outline" size={26} color="#FFFFFF" />
        </Pressable>
      </View>

      {/* Channels / Messages section tabs */}
      <View
        accessibilityRole="tablist"
        className="mt-2 flex-row border-b border-[#2B2B2B]"
      >
        <SectionTab
          label="Channels"
          active={section === "channels"}
          unread={channelUnreadCount}
          onPress={() => setSection("channels")}
        />
        <SectionTab
          label="Messages"
          unread={messageUnreadCount}
          active={section === "messages"}
          onPress={() => setSection("messages")}
        />
      </View>

      {isPageLoading || isTeamSelectionPending ? (
        <View className="flex-1 items-center justify-center">
          <Text className="font-sans text-[18px] leading-[26px] text-ink-muted-dark">
            Loading...
          </Text>
        </View>
      ) : isProfileError ? (
        <FetchErrorState title="Unable to load your profile" error={profileError} />
      ) : isTeamsError ? (
        <FetchErrorState title="Unable to load teams" error={teamsError} />
      ) : isOtherTeamUnreadError ? (
        <FetchErrorState
          title="Unable to load team unread counts"
          error={otherTeamUnreadError}
        />
      ) : liveError ? (
        <FetchErrorState
          title="Unable to keep chats updated"
          error={liveError}
        />
      ) : isUnreadCountsError ? (
        <FetchErrorState
          title="Unable to load unread message counts"
          error={unreadCountsError}
        />
      ) : section === "channels" && isChannelsError ? (
        <FetchErrorState title="Unable to load channels" error={channelsError} />
      ) : section === "messages" && isConvError ? (
        <FetchErrorState
          title="Unable to load conversations"
          error={conversationsError}
        />
      ) : section === "channels" && !team ? (
        <NoTeamState />
      ) : section === "channels" ? (
        <FlatList
          data={LOADING ? [] : displayedChannels}
          keyExtractor={(c) => c.id}
          renderItem={({ item }) => (
            <ChannelCard
              channel={item}
              onPress={() =>
                openChannel({
                  conversationId: item.conversationId,
                  name: item.name.toLowerCase(),
                  teamId: team?.teamId,
                  teamName: team?.name,
                  memberCount: team ? String(team.memberCount) : undefined,
                })
              }
            />
          )}
          contentContainerClassName="gap-3 p-5"
          ListEmptyComponent={emptyState("No channels yet")}
        />
      ) : (
        <FlatList
          data={LOADING ? [] : displayedConversations}
          keyExtractor={(c) => c.id}
          renderItem={({ item }) => {
            // Only the other people: the row and the chat header leave out the current user.
            const others = item.participants.filter(
              (_, index) => item.participantIds[index] !== profile?.userId,
            );
            const conversation = {
              ...item,
              participants: others,
            };
            return (
              <MessageRow
                conversation={conversation}
                onPress={() =>
                  openDirectMessage({
                    conversationId: item.id,
                    name: conversation.participants.join(", "),
                    tone: item.isStaff ? "brand" : "light",
                  })
                }
              />
            );
          }}
          contentContainerClassName="px-5 pb-5"
          ListEmptyComponent={emptyState("No messages yet")}
          ListHeaderComponent={
            <View className="pb-2 pt-4">
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  router.push({
                    pathname: "/tabs/chats/new-message",
                    params: { teamId: team?.teamId ?? "" },
                  });
                }}
                className="min-h-[52px] flex-row items-center justify-center gap-2 rounded-lg bg-brand active:opacity-80"
              >
                <View aria-hidden>
                  <NewMessageIcon width={24} height={24} />
                </View>
                <Text className="font-sans-bold text-[18px] leading-[26px] text-on-brand">
                  New message
                </Text>
              </Pressable>
            </View>
          }
        />
      )}

      {dropdownOpen && team && (
        <TeamDropdown
          visible={dropdownOpen}
          top={headerBottom}
          teams={teams}
          selectedId={team.id}
          onSelect={(id) => {
            const selectedTeam = teamOptions.find((option) => option.id === id);
            if (selectedTeam) {
              pendingTeamId.current = selectedTeam.teamId;
              router.setParams({ teamId: selectedTeam.teamId });
            }
            setDropdownOpen(false);
          }}
          onClose={() => setDropdownOpen(false)}
        />
      )}
    </SafeAreaView>
  );
}
