import { render } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import type LegacyPressableType from '../components/Pressable/Pressable';
import { GestureObjects as Gesture } from '../handlers/gestures/gestureObjects';
import type { HoverGesture } from '../handlers/gestures/hoverGesture';
import { GestureHandlerRootView } from '../index';
import { fireGestureHandler } from '../jestUtils';
import { State } from '../State';

// The Jest setup replaces Pressable with a mock; this test needs the real one.
jest.unmock('../components/Pressable/Pressable');

const LegacyPressable = jest.requireActual<{
  default: typeof LegacyPressableType;
}>('../components/Pressable/Pressable').default;

// LegacyPressable builds its hover gesture internally, so capture the instance
// it creates to be able to drive it.
function captureHoverGestures() {
  const created: HoverGesture[] = [];
  const lastCreated = () => {
    const gesture = created.at(-1);
    if (!gesture) {
      throw new Error('LegacyPressable did not create a hover gesture');
    }
    return gesture;
  };
  const original = Gesture.Hover.bind(Gesture);

  jest.spyOn(Gesture, 'Hover').mockImplementation(() => {
    const gesture = original();
    created.push(gesture);
    return gesture;
  });

  return lastCreated;
}

describe('LegacyPressable', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test('does not call a delayed onHoverOut after unmounting', () => {
    const getHoverGesture = captureHoverGestures();
    const onHoverOut = jest.fn();

    const { unmount } = render(
      <GestureHandlerRootView>
        <LegacyPressable delayHoverOut={100} onHoverOut={onHoverOut}>
          <Text>Press me</Text>
        </LegacyPressable>
      </GestureHandlerRootView>
    );

    fireGestureHandler(getHoverGesture(), [
      { state: State.BEGAN },
      { state: State.FAILED },
    ]);

    unmount();
    jest.advanceTimersByTime(200);

    expect(onHoverOut).not.toHaveBeenCalled();
  });

  test('still calls a delayed onHoverOut while mounted', () => {
    const getHoverGesture = captureHoverGestures();
    const onHoverOut = jest.fn();

    render(
      <GestureHandlerRootView>
        <LegacyPressable delayHoverOut={100} onHoverOut={onHoverOut}>
          <Text>Press me</Text>
        </LegacyPressable>
      </GestureHandlerRootView>
    );

    fireGestureHandler(getHoverGesture(), [
      { state: State.BEGAN },
      { state: State.FAILED },
    ]);
    jest.advanceTimersByTime(200);

    expect(onHoverOut).toHaveBeenCalledTimes(1);
  });
});
