import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import {
  AtkinsonHyperlegible_400Regular,
  AtkinsonHyperlegible_700Bold,
  useFonts,
} from "@expo-google-fonts/atkinson-hyperlegible";
import {
  deleteMessage,
  editMessage,
  sendMessage,
} from "@/services/messageService";
import {
  getUnreadMessageCount,
  markConversationRead,
} from "@/services/conversationService";
import "../../global.css";

if (__DEV__) {
  Object.assign(globalThis, {
    testSendMessage: (conversationId: string, text: string) =>
      sendMessage(conversationId, text),
    testEditMessage: (
      conversationId: string,
      messageId: string,
      text: string,
    ) => editMessage(conversationId, messageId, text),
    testDeleteMessage: (conversationId: string, messageId: string) =>
      deleteMessage(conversationId, messageId),
    testGetUnreadMessageCount: (conversationId: string) =>
      getUnreadMessageCount(conversationId),
    testMarkConversationRead: (conversationId: string) =>
      markConversationRead(conversationId),
  });
}

const queryClient = new QueryClient();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    AtkinsonHyperlegible_400Regular,
    AtkinsonHyperlegible_700Bold,
    AtkinsonHyperlegibleRegular: AtkinsonHyperlegible_400Regular,
    AtkinsonHyperlegibleBold: AtkinsonHyperlegible_700Bold,
  });

  // Fall back to the system font if loading fails
  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="auth" />
      </Stack>
    </QueryClientProvider>
  );
}
