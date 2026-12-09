import { type ComponentRef, useCallback, useEffect, useRef, useState } from "react";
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

import { router, useFocusEffect } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import TeamDropdown, { type TeamOption } from "@/components/chats/TeamDropdown";
import MessageRow, {
  type MessageRowConversation,
} from "@/components/chats/MessageRow";
import { formatChatTime } from "@/utils/formatChatTime";
import { openChannel, openDirectMessage } from "@/utils/chatNavigation";
import type { Channel, Role } from "@/types";
import { getProfile } from "@/services/profileService";
import { auth } from "@/firebase";
import { withTimeout } from "@/utils/withTimeout";
import {
  fetchTeamOptions,
  getUsersTeams,
} from "@/services/teamService";
import {
  convertConvListToMessageRowConvList,
  convertUserChannelsToChannels,
  fetchOrCreateTeamChannelsForUser,
  fetchConversationsForUserAndTeam,
} from "@/services/conversationService";

// PLACEHOLDER until chats are fetched
const LOADING = false;

// Retry a failed profile load once before showing the error.
const CHAT_QUERY_RETRIES = 1;

// A Firestore read that hasn't answered by now is treated as hung, so the
// screen shows an error (and retries) instead of "Loading..." forever.
const PROFILE_LOAD_TIMEOUT_MS = 15_000;

// newest conversation first
const byMostRecent = (a: { updatedAt: number }, b: { updatedAt: number }) =>
  b.updatedAt - a.updatedAt;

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
function ChannelCard({ channel, onPress }: { channel: Channel; onPress: () => void }) {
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
          ? `${label}, ${unread} unread ${unread === 1 ? "conversation" : "conversations"}`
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
  const [section, setSection] = useState<Section>("channels");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string | undefined>();

  const headerRef = useRef<ComponentRef<typeof View>>(null);
  const [headerBottom, setHeaderBottom] = useState(0);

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
    data: teams = [],
    isLoading: isTeamsLoading,
    isError: isTeamsError,
    error: teamsError,
  } = useQuery<TeamOption[]>({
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
    teams.find((option) => option.id === selectedTeamId) ?? teams[0];

  const { data: conversations = [],
    isLoading: isConvLoading,
    isError: isConvError,
    error: conversationsError, } = useQuery<MessageRowConversation[]>({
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

  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      for (const key of ["chatTeams", "chatChannels", "chatConversations"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    }, [queryClient]),
  );

  const { data: channels = [],
    isLoading: isChannelsLoading,
    isFetching: isChannelsFetching,
    isError: isChannelsError,
    error: channelsError, } = useQuery<Channel[]>({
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
    const loadUserProfile = async () => {
      // check if there is a user currently logged in
      const uid = auth.currentUser?.uid;
      if (!uid) {
        router.replace("/auth/login");
        setIsProfileLoading(false);
        return;
      }
      try {
        const userProfile = await getProfile(uid);
        if (!userProfile.role) {
          throw new Error("Your Firestore profile is missing a role.");
        }
        // Same "First Last" format as the participant names on message rows.
        const name = [userProfile.firstName?.trim(), userProfile.lastName?.trim()]
          .filter(Boolean)
          .join(" ");
        setProfile({ userId: uid, role: userProfile.role, name });
      } catch (error) {
        console.error("Failed to load user profile:", error);
        Alert.alert(
          "Unable to load profile",
          error instanceof Error ? error.message : "Please try again.",
        );
      } finally {
        setIsProfileLoading(false);
      }
    };

    void loadUserProfile();
  }, []);

  const isPageLoading =
    isProfileLoading ||
    isTeamsLoading ||
    isConvLoading ||
    isChannelsLoading ||
    // Refetches (e.g. reopening Chats) update the list in place; only block the screen
    // while there are no channels to show yet.
    (isChannelsFetching && channels.length === 0);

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
          onPress={() => setSection("channels")}
        />
        <SectionTab
          label="Messages"
          unread={conversations.filter((c) => c.unread > 0).length}
          active={section === "messages"}
          onPress={() => setSection("messages")}
        />
      </View>

      {isPageLoading ? (
        <View className="flex-1 items-center justify-center">
          <Text className="font-sans text-[18px] leading-[26px] text-ink-muted-dark">
            Loading...
          </Text>
        </View>
      ) : isProfileError ? (
        <FetchErrorState title="Unable to load your profile" error={profileError} />
      ) : isTeamsError ? (
        <FetchErrorState title="Unable to load teams" error={teamsError} />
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
          data={LOADING ? [] : channels}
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
          data={LOADING ? [] : conversations}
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
            setSelectedTeamId(id);
            setDropdownOpen(false);
          }}
          onClose={() => setDropdownOpen(false)}
        />
      )}
    </SafeAreaView>
  );
}
