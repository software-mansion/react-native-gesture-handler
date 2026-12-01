import * as React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  InterceptingGestureDetector,
  Touchable,
  useTapGesture,
  VirtualGestureDetector,
} from 'react-native-gesture-handler';

type Log = (message: string) => void;

function Link({ name, log }: { name: string; log: Log }) {
  const tap = useTapGesture({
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
  log,
}: {
  name: string;
  translateY?: number;
  log: Log;
}) {
  return (
    <InterceptingGestureDetector>
      <Text
        style={[
          styles.paragraph,
          translateY !== undefined && { transform: [{ translateY }] },
        ]}>
        {name}: tap <Link name={name} log={log} /> in the middle of the text.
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
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
  },
});
