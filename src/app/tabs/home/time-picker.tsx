import { useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, type TextInputInstance } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@react-native-vector-icons/ionicons';

import AppButton from '@/components/team/AppButton';
import { Meridiem, TimeField } from '@/components/events/TimeField';

// ensures the user-entered time is valid
const isValidTime = (t: string) => {
  const matched = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!matched) return false;
  const hours = Number(matched[1]);
  const minutes = Number(matched[2]);
  return hours >= 1 && hours <= 12 && minutes <= 59;
};

// splits a saved time like "hh:mm AM" into "hh:mm" and "AM" for pre-filling values when re-entering the Time Picker page
const splitTime = (t?: string): [string, Meridiem | undefined] => {
  const [time = '', m] = (t ?? '').split(' ');
  return [time, m === 'AM' || m === 'PM' ? m : undefined];
};

// converts "hh:mm" + AM/PM to minutes since midnight for validating that entered end time is after start time (e.g. "10:00" AM -> 600)
const toMinutes = (t: string, m: Meridiem) => {
  const [h, min] = t.split(':').map(Number);
  return ((h % 12) + (m === 'PM' ? 12 : 0)) * 60 + min;
};

export default function TimePickerScreen() {
  // passed in by the event creation page and sent back
  const { eventId, teamId, date, startTime, endTime, location } = useLocalSearchParams<{
    eventId?: string;
    teamId?: string;
    date?: string;
    startTime?: string;
    endTime?: string;
    location?: string;
  }>();
  const [initStart, initStartM] = splitTime(startTime);
  const [initEnd, initEndM] = splitTime(endTime);
  const [start, setStart] = useState(initStart);
  const [startM, setStartM] = useState<Meridiem>(initStartM ?? 'AM');
  const [end, setEnd] = useState(initEnd);
  const [endM, setEndM] = useState<Meridiem>(initEndM ?? 'PM');
  // each field's error, shown under that field (both can show at once)
  const [errors, setErrors] = useState<{ start?: string; end?: string }>({});
  const startRef = useRef<TextInputInstance>(null);
  const endRef = useRef<TextInputInstance>(null);

  // clears that field's error whenever it changes
  const edit = <T,>(field: 'start' | 'end', set: (v: T) => void) => (v: T) => {
    set(v);
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  // Save Time button functionality
  const save = () => {
    const startError = !start ? 'Enter a start time' : !isValidTime(start) ? 'Enter a start time like 10:00' : undefined;
    const endError =
      !end ? 'Enter an end time'
      : !isValidTime(end) ? 'Enter an end time like 10:00'
      : !startError && toMinutes(end, endM) <= toMinutes(start, startM) ? `End time must be after ${start} ${startM}`
      : undefined;

    if (startError || endError) {
      setErrors({ start: startError, end: endError });
      // move screen reader focus to the first field with an error
      const ref: RefObject<TextInputInstance | null> = startError ? startRef : endRef;
      // wait for the error to render for the screen reader to process the focus change
      setTimeout(() => {
        if (ref.current) AccessibilityInfo.sendAccessibilityEvent(ref.current, 'focus');
      }, 300);
      return;
    }

    // dismissTo returns to the existing event creation screen instead of pushing a new copy
    router.dismissTo({
      pathname: '/tabs/home/new-event',
      params: { eventId, teamId, date, startTime: `${start} ${startM}`, endTime: `${end} ${endM}`, location },
    });
  };

  return (
    <ScrollView className="flex-1 bg-black" contentContainerClassName="gap-6 px-4 pt-6 pb-10">
      <Stack.Screen
        options={{
          headerTitleAlign: 'center',
          // back button
          headerLeft: () => (
            <Pressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/tabs/home'))}
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={10}
              className="h-12 w-12 items-center justify-center active:opacity-70"
            >
              <Ionicons name="chevron-back" size={28} color="#FFFFFF"/>
            </Pressable>
          )
        }}
      />
      <TimeField
        ref={startRef}
        label="Enter start time"
        accessibilityLabel="Start time"
        value={start}
        onChangeValue={edit('start', setStart)}
        meridiem={startM}
        onChangeMeridiem={edit('start', setStartM)}
        error={errors.start}
      />
      <TimeField
        ref={endRef}
        label="Enter end time"
        accessibilityLabel="End time"
        value={end}
        onChangeValue={edit('end', setEnd)}
        meridiem={endM}
        onChangeMeridiem={edit('end', setEndM)}
        error={errors.end}
      />
      <AppButton
        title="Save time"
        accessibilityLabel="Save time" 
        variant="secondary" onPress={save} 
        className="w-full px-4"
      />
    </ScrollView>
  );
}
