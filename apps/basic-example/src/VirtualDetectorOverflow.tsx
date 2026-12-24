import * as React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  InterceptingGestureDetector,
  Touchable,
  useTapGesture,
  VirtualGestureDetector,
} from 'react-native-gesture-handler';

type Log = (message: string) => void;

function Link({
  name,
  enabled,
  log,
}: {
  name: string;
  enabled?: boolean;
  log: Log;
}) {
  const tap = useTapGesture({
    enabled,
    disableReanimated: true,
    onActivate: () => log(`${name}: link pressed`),
  });

  return (
    <VirtualGestureDetector gesture={tap}>
      <Text style={styles.link} testID={`overflow-${name}-link`}>
        this link
      </Text>
    </VirtualGestureDetector>
  );
}

function Paragraph({
  name,
  translateY,
  linkEnabled,
  log,
}: {
  name: string;
  translateY?: number;
  linkEnabled?: boolean;
  log: Log;
}) {
  return (
    <InterceptingGestureDetector>
      <Text
        testID={`overflow-${name}-paragraph`}
        style={[
          styles.paragraph,
          translateY !== undefined && { transform: [{ translateY }] },
        ]}>
        {name} <Link name={name} enabled={linkEnabled} log={log} /> {name}
      </Text>
    </InterceptingGestureDetector>
  );
}

export default function VirtualDetectorOverflow() {
  const [events, setEvents] = React.useState<{ id: number; message: string }[]>(
    []
  );
  const nextEventId = React.useRef(0);
  const log = React.useCallback((message: string) => {
    const event = { id: nextEventId.current++, message };
    setEvents((previous) => [event, ...previous].slice(0, 6));
  }, []);

  return (
    <View style={styles.container} testID="overflow-virtual-detector-screen">
      <Text style={styles.title}>Virtual detector overflow</Text>
      <View style={styles.events} testID="overflow-events">
        {events.length === 0 ? (
          <Text testID="overflow-event-empty">No events yet</Text>
        ) : (
          events.map((event) => <Text key={event.id}>{event.message}</Text>)
        )}
      </View>

      <Touchable
        testID="overflow-A-touchable"
        onPress={() => log('A: Touchable pressed')}>
        <Paragraph name="A" translateY={-0.7} log={log} />
      </Touchable>

      <Touchable
        testID="overflow-B-touchable"
        onPress={() => log('B: Touchable pressed')}>
        <Paragraph name="B" log={log} />
      </Touchable>

      <View testID="overflow-C-view">
        <Paragraph name="C" translateY={-0.7} log={log} />
      </View>

      <Touchable
        testID="overflow-D-touchable"
        onPress={() => log('D: Touchable pressed')}>
        <Paragraph name="D" translateY={-0.7} linkEnabled={false} log={log} />
      </Touchable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: 24,
    padding: 20,
  },
  events: {
    height: 110,
  },
  link: {
    color: 'dodgerblue',
  },
  paragraph: {
    fontSize: 18,
    // Android exposes the paragraph instead of the inline link in its
    // accessibility tree. Keep the link at the paragraph's tap center.
    textAlign: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
  },
});
