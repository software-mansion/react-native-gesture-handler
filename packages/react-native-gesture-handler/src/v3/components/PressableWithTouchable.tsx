import React, { useEffect, useRef, useState } from 'react';
import type { Insets, LayoutChangeEvent } from 'react-native';

import type { ButtonEvent } from '../../components/GestureHandlerButton';
import type {
  InnerPressableEvent,
  PressableDimensions,
  PressableProps,
} from '../../components/Pressable/PressableProps';
import {
  addInsets,
  isActivatedWithoutPointer,
  isTouchWithinInset,
  numberAsInset,
} from '../../components/Pressable/utils';
import { PressabilityDebugView } from '../../handlers/PressabilityDebugView';
import { isTestEnv } from '../../utils';
import { pointerStyle } from './pointerStyle';
import { Touchable } from './Touchable/Touchable';

const IS_TEST_ENV = isTestEnv();
const noop = () => undefined;

// RN's Pressable default. Touchable's own default is 600ms
const DEFAULT_LONG_PRESS_DURATION = 500;
// Pressable has no native opacity/scale animation. The press-in duration only matters without
// `immediatePressOut`: it is how long a platform-deferred quick tap keeps `pressed` before
// onPressOut. 130 ms matches RN's minPressDuration.
const PRESSABLE_ANIMATION_DURATION = { in: 50, out: 100, tap: { in: 130 } };

type Timers = {
  press: ReturnType<typeof setTimeout> | null;
  hoverIn: ReturnType<typeof setTimeout> | null;
  hoverOut: ReturnType<typeof setTimeout> | null;
};

function normalizeInset(value: Insets | number | null | undefined): Insets {
  return typeof value === 'number'
    ? numberAsInset(value)
    : (value ?? numberAsInset(0));
}

function buttonToInner(event: ButtonEvent): InnerPressableEvent {
  return {
    identifier: 0,
    locationX: event.x,
    locationY: event.y,
    pageX: event.absoluteX,
    pageY: event.absoluteY,
    target: 0,
    timestamp: Date.now(),
    touches: [],
    changedTouches: [],
    force: undefined,
  };
}

function buttonToPressableEvent(event: ButtonEvent) {
  const inner = buttonToInner(event);

  return {
    nativeEvent: {
      ...inner,
      touches: [inner],
      changedTouches: [inner],
    },
  };
}

const PressableWithTouchable = (props: PressableProps) => {
  const {
    testOnly_pressed,
    hitSlop,
    pressRetentionOffset,
    delayHoverIn,
    delayHoverOut,
    delayLongPress,
    unstable_pressDelay,
    onHoverIn,
    onHoverOut,
    onPress,
    onPressIn,
    onPressOut,
    onLongPress,
    onLayout,
    style,
    children,
    android_disableSound,
    android_ripple,
    disabled,
    accessible,
    ref,
    immediatePressOut = false,
    ...rest
  } = props;

  // Drop props Touchable doesn't take: `cancelable`/`dimensionsAfterResize` are
  // unsupported; the relation props are handled by the wrapper.
  //
  /* eslint-disable @typescript-eslint/no-unused-vars */
  const {
    cancelable,
    dimensionsAfterResize,
    simultaneousWith,
    requireToFail,
    block,
    ...remainingProps
  } = rest;
  /* eslint-enable @typescript-eslint/no-unused-vars */

  const [pressed, setPressed] = useState(false);
  const timers = useRef<Timers>({ press: null, hoverIn: null, hoverOut: null });
  const dimensions = useRef<PressableDimensions>({ width: 0, height: 0 });

  // Whether the in-progress press activated within hitSlop (see handlePressIn).
  const isActive = useRef(false);

  useEffect(
    () => () => {
      const pending = timers.current;

      if (pending.press) {
        clearTimeout(pending.press);
      }

      if (pending.hoverIn) {
        clearTimeout(pending.hoverIn);
      }

      if (pending.hoverOut) {
        clearTimeout(pending.hoverOut);
      }
    },
    []
  );

  // RN's ripple config allows `null` on every field; Touchable's excludes it.
  // Normalize `null` → `undefined` so the types line up.
  const androidRipple = android_ripple
    ? {
        color: android_ripple.color ?? undefined,
        borderless: android_ripple.borderless ?? undefined,
        radius: android_ripple.radius ?? undefined,
        foreground: android_ripple.foreground ?? undefined,
      }
    : undefined;

  // Activation is gated to `normalizedHitSlop` (see handlePressIn); the native
  // button gets the wider `appliedHitSlop` so an active press is retained out
  // to hitSlop + pressRetentionOffset before it cancels.
  const normalizedHitSlop = normalizeInset(hitSlop);
  const appliedHitSlop = addInsets(
    normalizedHitSlop,
    normalizeInset(pressRetentionOffset)
  );

  // Long press is measured from onPressIn, which `unstable_pressDelay` defers,
  // so fold it in to match RN / StatefulPressable.
  const resolvedDelayLongPress =
    (delayLongPress ?? DEFAULT_LONG_PRESS_DURATION) +
    (unstable_pressDelay ?? 0);

  const handleLayout = (event: LayoutChangeEvent) => {
    onLayout?.(event);
    dimensions.current = event.nativeEvent.layout;
  };

  const firePressIn = (event: ButtonEvent) => {
    setPressed(true);
    onPressIn?.(buttonToPressableEvent(event));
  };

  const handlePressIn = (event: ButtonEvent) => {
    // A down in the retention-only zone is held by the button but isn't a press; a press with no pointer has no down.
    isActive.current =
      isActivatedWithoutPointer(event) ||
      isTouchWithinInset(
        dimensions.current,
        normalizedHitSlop,
        buttonToInner(event)
      );

    if (!isActive.current) {
      return;
    }

    if (unstable_pressDelay) {
      // Drop a still-pending timer so a re-entrant press can't double-fire.
      if (timers.current.press) {
        clearTimeout(timers.current.press);
      }

      timers.current.press = setTimeout(() => {
        timers.current.press = null;
        firePressIn(event);
      }, unstable_pressDelay);
      return;
    }

    firePressIn(event);
  };

  const handlePressOut = (event: ButtonEvent) => {
    // Not cleared here: onPress can fire on either side of onPressOut (a quick
    // tap defers onPressOut) and must stay suppressed too; isActive resets on
    // the next press-in.
    if (!isActive.current) {
      return;
    }

    // If the touch is released before `unstable_pressDelay` elapses, RN still
    // emits the deferred `onPressIn` before `onPressOut` — flush it now.
    if (timers.current.press) {
      clearTimeout(timers.current.press);
      timers.current.press = null;
      firePressIn(event);
    }

    setPressed(false);
    onPressOut?.(buttonToPressableEvent(event));
  };

  const handlePress = onPress
    ? (event: ButtonEvent) => {
        if (isActive.current) {
          onPress(buttonToPressableEvent(event));
        }
      }
    : undefined;

  const handleLongPress = onLongPress
    ? (event: ButtonEvent) => {
        if (!isActive.current) {
          return;
        }
        // Flush the deferred onPressIn so it can't arrive after onLongPress
        // (e.g. delayLongPress={0} makes the two timers coincide).
        if (timers.current.press) {
          clearTimeout(timers.current.press);
          timers.current.press = null;
          firePressIn(event);
        }
        onLongPress(buttonToPressableEvent(event));
      }
    : undefined;

  // Wire each handler whenever the opposite side can leave a pending timer, so a
  // delayed hover callback is cancelled once the pointer leaves/re-enters.
  const needsHoverIn =
    onHoverIn != null || (onHoverOut != null && !!delayHoverOut);
  const needsHoverOut =
    onHoverOut != null || (onHoverIn != null && !!delayHoverIn);

  const handleHoverIn = needsHoverIn
    ? (event: ButtonEvent) => {
        if (timers.current.hoverOut) {
          clearTimeout(timers.current.hoverOut);
          timers.current.hoverOut = null;
        }

        if (!onHoverIn) {
          return;
        }

        if (delayHoverIn) {
          timers.current.hoverIn = setTimeout(() => {
            timers.current.hoverIn = null;
            onHoverIn(buttonToPressableEvent(event));
          }, delayHoverIn);
          return;
        }

        onHoverIn(buttonToPressableEvent(event));
      }
    : undefined;

  const handleHoverOut = needsHoverOut
    ? (event: ButtonEvent) => {
        if (timers.current.hoverIn) {
          clearTimeout(timers.current.hoverIn);
          timers.current.hoverIn = null;
        }

        if (!onHoverOut) {
          return;
        }

        if (delayHoverOut) {
          timers.current.hoverOut = setTimeout(() => {
            timers.current.hoverOut = null;
            onHoverOut(buttonToPressableEvent(event));
          }, delayHoverOut);
          return;
        }

        onHoverOut(buttonToPressableEvent(event));
      }
    : undefined;

  // `testOnly_pressed` forces the pressed state for snapshots/tests. Derive the
  // displayed value from it each render, keeping the interactive `pressed` state
  // independent (seeded to false) so clearing the prop doesn't leave it stuck.
  const displayPressed = testOnly_pressed ?? pressed;

  const resolvedStyle =
    typeof style === 'function' ? style({ pressed: displayPressed }) : style;

  const resolvedChildren =
    typeof children === 'function'
      ? children({ pressed: displayPressed })
      : children;

  // Testing-library calls the `testOnly_*` props in place of the native press
  // events. A disabled button never fires them, so each callback given is
  // swapped for a no-op rather than dropped: an unset prop would let
  // testing-library fall back to handlers further up the tree, like the ones
  // `Touchable` gets below, and those can still run. Callbacks that weren't
  // given stay unset, as on an enabled button.
  const testOnlyHandler = <T,>(handler: T) =>
    IS_TEST_ENV ? (handler && disabled === true ? noop : handler) : undefined;

  return (
    <Touchable
      {...remainingProps}
      ref={ref}
      accessible={accessible !== false}
      disabled={disabled === true}
      hitSlop={appliedHitSlop}
      onLayout={handleLayout}
      androidRipple={androidRipple}
      touchSoundDisabled={android_disableSound ?? undefined}
      delayLongPress={resolvedDelayLongPress}
      style={[pointerStyle, resolvedStyle]}
      animationDuration={PRESSABLE_ANIMATION_DURATION}
      immediatePressOut={immediatePressOut}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      onLongPress={handleLongPress}
      onHoverIn={handleHoverIn}
      onHoverOut={handleHoverOut}
      testOnly_onPress={testOnlyHandler(onPress)}
      testOnly_onPressIn={testOnlyHandler(onPressIn)}
      testOnly_onPressOut={testOnlyHandler(onPressOut)}
      testOnly_onLongPress={testOnlyHandler(onLongPress)}
      testOnly_onHoverIn={testOnlyHandler(onHoverIn)}
      testOnly_onHoverOut={testOnlyHandler(onHoverOut)}>
      {resolvedChildren}
      {__DEV__ ? (
        <PressabilityDebugView color="red" hitSlop={normalizedHitSlop} />
      ) : null}
    </Touchable>
  );
};

export default PressableWithTouchable;
