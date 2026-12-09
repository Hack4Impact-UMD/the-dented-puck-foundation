import { useCallback, useRef, useState } from "react";
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  type PressableInstance,
  type TextInputInstance,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { AuthTextField } from "@/components/auth/AuthTextField";
import { AuthButton } from "@/components/auth/AuthButton";
import { AuthErrorMessage } from "@/components/auth/AuthErrorMessage";
import { PickerRow } from "@/components/events/PickerRow";
import {
  formatEventDate,
  fromDateParam,
  startOfToday,
} from "@/components/events/eventFormat";
import { useHomeDashboard } from "@/hooks/useHomeDashboard";
import { createEvent } from "@/services/eventService";
import {
  SCREEN_READER_FOCUS_DELAY_MS,
  focusAccessibility,
  type FocusTarget,
} from "@/utils/accessibility";

const PLACEHOLDER_COLOR = "#BDBDBD";

// Moves screen reader focus after the Create press has settled
function focusLater(target: FocusTarget | null) {
  setTimeout(() => focusAccessibility(target), SCREEN_READER_FOCUS_DELAY_MS);
}

function combineDateAndTime(date: Date, time: string): Date {
  const [clockPart, meridiem] = time.trim().split(/\s+/);
  const [rawHours, rawMinutes] = (clockPart ?? "").split(":").map(Number);
  const hours =
    (rawHours % 12) + (meridiem?.toUpperCase() === "PM" ? 12 : 0);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hours,
    rawMinutes || 0,
  );
}

export default function NewEventScreen() {
  const { teamId, date, startTime, endTime, location } = useLocalSearchParams<{
    teamId: string;
    date?: string;
    startTime?: string;
    endTime?: string;
    location?: string;
  }>();
  const { refresh } = useHomeDashboard();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const titleRef = useRef<TextInputInstance>(null);
  const dateRowRef = useRef<PressableInstance>(null);
  const timeRowRef = useRef<PressableInstance>(null);
  const locationRowRef = useRef<PressableInstance>(null);

  const titleError =
    submitted && !title.trim() ? "Enter an event name" : undefined;
  const isPastDate = !!date && fromDateParam(date) < startOfToday();
  const dateError = !submitted
    ? undefined
    : !date
      ? "Select a date"
      : isPastDate
        ? "Select a date that hasn't passed"
        : undefined;
  const timeError =
    submitted && (!startTime || !endTime)
      ? "Select start and end time"
      : undefined;
  const locationError =
    submitted && !location?.trim() ? "Select a location" : undefined;

  const create = useMutation({
    mutationFn: ({
      eventDate,
      start,
      end,
      eventLocation,
    }: {
      eventDate: Date;
      start: Date;
      end: Date;
      eventLocation: string;
    }) =>
      createEvent({
        title: title.trim(),
        notes: notes.trim(),
        date: eventDate,
        startTime: start,
        endTime: end,
        location: eventLocation,
        teamId: Number(teamId),
      }),
    // Go to Home first so Back from the event page lands on Home, not this form
    onSuccess: (eventId) => {
      refresh();
      router.dismissTo("/tabs/home");
      router.push({ pathname: "/tabs/home/event/[eventId]", params: { eventId } });
    },
    onError: (err) => {
      console.error("Failed to create event", teamId, err);
      AccessibilityInfo.announceForAccessibility(
        "Couldn't create the event. Try again.",
      );
    },
  });

  function handleCreate() {
    setSubmitted(true);
    if (!title.trim()) return focusLater(titleRef.current);
    if (!date || isPastDate) return focusLater(dateRowRef.current);
    if (!startTime || !endTime) return focusLater(timeRowRef.current);
    if (!location?.trim()) return focusLater(locationRowRef.current);

    const eventDate = fromDateParam(date);
    create.mutate({
      eventDate,
      start: combineDateAndTime(eventDate, startTime),
      end: combineDateAndTime(eventDate, endTime),
      eventLocation: location.trim(),
    });
  }

  // Put screen reader focus on the Date row so the new value is read when coming back from Date Picker
  useFocusEffect(
    useCallback(() => {
      if (!date) return;
      const timer = setTimeout(
        () => focusAccessibility(dateRowRef.current),
        SCREEN_READER_FOCUS_DELAY_MS,
      );
      return () => clearTimeout(timer);
    }, [date]),
  );

  return (
    <KeyboardAvoidingView
      className="flex-1"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerClassName="gap-4 px-4 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <AuthTextField
          ref={titleRef}
          error={titleError}
          label="Event name"
          placeholder="Enter event name"
          placeholderTextColor={PLACEHOLDER_COLOR}
          returnKeyType="next"
          value={title}
          onChangeText={setTitle}
        />
        <PickerRow
          ref={dateRowRef}
          label="Date"
          placeholder="Select date"
          value={date ? formatEventDate(fromDateParam(date)) : undefined}
          hint="Opens the date picker"
          error={dateError}
          onPress={() =>
            router.push({
              pathname: "/tabs/home/new-event-date",
              params: { teamId, date, startTime, endTime, location },
            })
          }
        />
        <PickerRow
          ref={timeRowRef}
          label="Time"
          placeholder="Select start and end time"
          value={startTime && endTime ? `${startTime} – ${endTime}` : undefined}
          hint="Opens the time picker"
          error={timeError}
          onPress={() =>
            router.push({
              pathname: "/tabs/home/time-picker",
              params: { teamId, date, startTime, endTime, location },
            })
          }
        />
        <PickerRow
          ref={locationRowRef}
          label="Location"
          placeholder="Select location"
          value={location || undefined}
          hint="Opens location search"
          error={locationError}
          onPress={() =>
            router.push({
              pathname: "/tabs/home/new-event-location",
              params: { teamId, date, startTime, endTime, location },
            })
          }
        />
        <AuthTextField
          label="Note for players (optional)"
          accessibilityLabel="Note for players, optional"
          placeholder="What should players know?"
          placeholderTextColor={PLACEHOLDER_COLOR}
          multiline
          textAlignVertical="top"
          style={{ height: 140, paddingTop: 16 }}
          value={notes}
          onChangeText={setNotes}
        />
        {create.isError ? (
          <AuthErrorMessage message="Couldn't create the event. Try again." />
        ) : null}
        <AuthButton
          label="Create Event"
          accessibilityLabel="Create event"
          loading={create.isPending}
          loadingLabel="Creating…"
          onPress={handleCreate}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
