import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

// Chatrooms sit outside the tabs so the tab bar is hidden (Figma 7220, 7300, 7310, 7311).
export default function ChatLayout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#010101' } }}>
        <Stack.Screen name="channel/[conversationId]/notifications" options={{ presentation: 'modal' }} />
      </Stack>
    </>
  );
}
