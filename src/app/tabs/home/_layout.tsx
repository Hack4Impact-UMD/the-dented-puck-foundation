import { Stack } from 'expo-router';

export default function HomeLayout() {
  return <Stack screenOptions={{ headerStyle: { backgroundColor: '#010101' }, headerTintColor: '#FFFFFF', headerTitleStyle: { fontFamily: 'AtkinsonHyperlegible_700Bold' }, contentStyle: { backgroundColor: '#010101' } }}>
    <Stack.Screen name="index" options={{ headerShown: false, animation: 'none' }} />
    <Stack.Screen name="discover" options={{ headerShown: false, animation: 'none' }} />
    <Stack.Screen name="schedule" options={{ title: 'Schedule' }} />
    <Stack.Screen name="nearby-teams" options={{ title: 'Teams Nearby' }} />
    <Stack.Screen name="search" options={{ headerShown: false, animation: 'none' }} />
    <Stack.Screen name="time-picker" options={{ title: 'Time' }} />
    <Stack.Screen name="notifications" options={{ headerShown: false }} />
    <Stack.Screen name="new-event" options={{ title: 'New Event', headerBackButtonDisplayMode: 'minimal' }} />
    <Stack.Screen name="new-event-date" options={{ title: 'Date', headerBackButtonDisplayMode: 'minimal' }} />
    <Stack.Screen name="new-event-location" options={{title: 'Location', headerBackButtonDisplayMode:'minimal'}}/>
  </Stack>;
}
