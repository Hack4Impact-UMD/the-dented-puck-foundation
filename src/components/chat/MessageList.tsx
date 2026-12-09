import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, type ForwardedRef, type ReactElement, type Ref } from 'react';
import {
  FlatList,
  Keyboard,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useScreenReaderProps, type ScreenReaderProps } from '@/components/accessibility';
import { buildMessageListItems, type MessageListItem } from '@/utils/chatFormat';
import { DateDivider } from './DateDivider';

export type MessageListHandle = { scrollToLatest: (animated?: boolean) => void };

type Props<T extends { id: string; timeSent: Date }> = ScreenReaderProps & {
  /** Oldest first, as `useMessages` returns them. */
  messages: T[];
  renderMessage: (message: T) => ReactElement;
  /** Space between messages: `dm` (bubbles, 7220) or `channel` (rows, 7300). */
  variant?: 'dm' | 'channel';
  /** Shown when there are no messages (loading, empty or error state). */
  empty?: ReactElement;
  /** Turns off scroll animation (pass `useReducedMotion()`). */
  reduceMotion?: boolean;
};

// How close to the bottom (px) still counts as "reading the latest messages".
const NEAR_BOTTOM = 120;

/**
 * Messages in a conversation, oldest at the top, with a date pill before each day (7220, 7300).
 * Opens at the newest message and follows new ones while you're at the bottom, including when
 * the keyboard opens. Not an inverted list, so screen readers read the messages in order.
 */
function MessageListInner<T extends { id: string; timeSent: Date }>(
  { messages, renderMessage, variant = 'dm', empty, reduceMotion = false, hideFromScreenReader, screenReaderOrder }: Props<T>,
  ref: ForwardedRef<MessageListHandle>,
) {
  const screenReaderProps = useScreenReaderProps({ hideFromScreenReader, screenReaderOrder });
  const listRef = useRef<FlatList<MessageListItem<T>>>(null);
  const atBottom = useRef(true);
  const items = useMemo(() => buildMessageListItems(messages), [messages]);

  const scrollToLatest = useCallback(
    (animated = !reduceMotion) => listRef.current?.scrollToEnd({ animated }),
    [reduceMotion],
  );
  useImperativeHandle(ref, () => ({ scrollToLatest }), [scrollToLatest]);

  // Keep the newest message above the keyboard.
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', () => {
      if (atBottom.current) scrollToLatest();
    });
    return () => subscription.remove();
  }, [scrollToLatest]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    atBottom.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - NEAR_BOTTOM;
  };

  return (
    <View {...screenReaderProps} className="flex-1">
      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) =>
          item.kind === 'day' ? (
            <DateDivider label={item.day.label} screenReaderLabel={item.day.spoken} hideFromScreenReader={hideFromScreenReader} />
          ) : (
            renderMessage(item.message)
          )
        }
        onScroll={onScroll}
        scrollEventThrottle={100}
        // New messages and the first load: stay on the newest one unless the user scrolled up.
        onContentSizeChange={() => {
          if (atBottom.current) listRef.current?.scrollToEnd({ animated: false });
        }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={empty}
        contentContainerClassName={`grow py-4 ${variant === 'channel' ? 'gap-6 px-5' : 'gap-4 px-4'}`}
      />
    </View>
  );
}

export const MessageList = forwardRef(MessageListInner) as <T extends { id: string; timeSent: Date }>(
  props: Props<T> & { ref?: Ref<MessageListHandle> },
) => ReactElement;
