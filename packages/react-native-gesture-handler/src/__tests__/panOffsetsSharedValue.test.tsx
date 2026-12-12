import { render } from '@testing-library/react-native';
import React from 'react';

import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from '../index';

jest.mock('react-native-worklets', () =>
  require('react-native-worklets/src/mock')
);

jest.mock('../handlers/gestures/reanimatedWrapper', () => ({
  Reanimated: {
    useHandler: jest.fn(() => ({
      doDependenciesDiffer: false,
      context: { lastUpdateEvent: undefined },
    })),
    useEvent: jest.fn(() => jest.fn()),
    useComposedEventHandler: jest.fn(() => jest.fn()),
    isSharedValue: (value: unknown): boolean =>
      value !== null &&
      typeof value === 'object' &&
      '__isFakeSharedValue' in value,
    useSharedValue: jest.fn(),
    setGestureState: jest.fn(),
  },
  Worklets: undefined,
}));

let isRendering = false;

// Reanimated warns when `.value` is read while React is rendering. A shared
// value inside an offsets array must therefore not be read by render-time
// validation.
function trackedSharedValue(initial: number) {
  const reads = jest.fn();

  return {
    reads,
    sharedValue: {
      __isFakeSharedValue: true,
      get value() {
        if (isRendering) {
          reads();
        }
        return initial;
      },
      set value(next: number) {
        initial = next;
      },
      addListener: jest.fn(),
      removeListener: jest.fn(),
    },
  };
}

function Pannable(props: { config: Parameters<typeof usePanGesture>[0] }) {
  isRendering = true;
  let pan;
  try {
    pan = usePanGesture(props.config);
  } finally {
    isRendering = false;
  }
  return <GestureDetector gesture={pan} />;
}

describe('usePanGesture offsets with shared values', () => {
  test.each(['activeOffsetX', 'activeOffsetY', 'failOffsetX', 'failOffsetY'])(
    'does not read a shared value in %s while rendering',
    (propName) => {
      const start = trackedSharedValue(-40);
      const end = trackedSharedValue(40);

      render(
        <GestureHandlerRootView>
          <Pannable
            config={
              {
                [propName]: [start.sharedValue, end.sharedValue],
              } as never
            }
          />
        </GestureHandlerRootView>
      );

      expect(start.reads).not.toHaveBeenCalled();
      expect(end.reads).not.toHaveBeenCalled();
    }
  );

  test('still rejects plain numbers of the wrong sign', () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() =>
      render(
        <GestureHandlerRootView>
          <Pannable config={{ activeOffsetX: [10, 20] }} />
        </GestureHandlerRootView>
      )
    ).toThrow('First element of activeOffsetX should be negative');
  });

  test('validates the plain number next to a shared value', () => {
    const end = trackedSharedValue(40);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() =>
      render(
        <GestureHandlerRootView>
          <Pannable config={{ failOffsetY: [10, end.sharedValue as never] }} />
        </GestureHandlerRootView>
      )
    ).toThrow('First element of failOffsetY should be negative');
  });
});
