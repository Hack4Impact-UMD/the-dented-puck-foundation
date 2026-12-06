import { ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AppButton from '@/components/team/AppButton';
import { ChoiceButton } from '@/components/ui/ChoiceButton';
import { RadioCard } from '@/components/ui/RadioCard';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SectionHeader } from '@/components/ui/SectionHeader';
import {
  MUTE_OPTIONS,
  NOTIFY_OPTIONS,
  useChannelNotificationSettings,
} from '@/hooks/useChannelNotificationSettings';
import type { ChannelParams } from '@/utils/chatNavigation';

/** Notifications for a channel (Figma 7311): what to be told about, and muting. */
export default function ChannelNotificationsScreen() {
  const { conversationId, name: rawName } = useLocalSearchParams<ChannelParams>();
  const name = rawName || 'team';
  const insets = useSafeAreaInsets();
  const { settings, update } = useChannelNotificationSettings(conversationId);
  const muteStatus = MUTE_OPTIONS.find((option) => option.value === settings.mute)?.status ?? 'Not muted. Pick a length to pause alerts.';

  return (
    <View className="flex-1 bg-black" style={{ paddingTop: insets.top }}>
      <ScreenHeader
        title={`Notifications for #${name}`}
        titleAlign="start"
        divider="subtle"
        trailing={{ kind: 'close', onPress: () => router.back() }}
        screenReaderParts={{ title: { label: `Notifications for ${name} channel` } }}
      />
      <ScrollView contentContainerClassName="gap-8 px-5 pb-6 pt-6">
        <View className="gap-3">
          <SectionHeader title="Notify me about" size="small" />
          <View accessibilityRole="radiogroup" accessibilityLabel="Notify me about" className="gap-3">
            {NOTIFY_OPTIONS.map((option) => (
              <RadioCard
                key={option.value}
                title={option.title}
                description={option.description(name)}
                selected={settings.notify === option.value}
                onPress={() => update({ notify: option.value })}
              />
            ))}
          </View>
        </View>

        <View className="gap-3">
          <SectionHeader title="Mute this channel for" size="small" />
          <View accessibilityRole="radiogroup" accessibilityLabel="Mute this channel for" className="flex-row flex-wrap gap-2">
            {MUTE_OPTIONS.map((option) => (
              <ChoiceButton
                key={option.value}
                label={option.label}
                selected={settings.mute === option.value}
                // Tapping the chosen length again unmutes.
                onPress={() => update({ mute: settings.mute === option.value ? null : option.value })}
                screenReaderHint={settings.mute === option.value ? 'Unmutes the channel' : undefined}
              />
            ))}
          </View>
          <Text accessibilityLiveRegion="polite" className="font-sans text-body text-ink-muted-dark">
            {muteStatus}
          </Text>
        </View>
      </ScrollView>
      <View className="border-t border-line-faint px-5 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 12) + 12 }}>
        <AppButton title="Done" size="compact" onPress={() => router.back()} className="w-full" />
      </View>
    </View>
  );
}
