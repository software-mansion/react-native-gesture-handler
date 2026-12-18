import type { PropsWithChildren, RefObject } from 'react';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type {
  EmitterSubscription,
  GestureResponderEvent,
  KeyboardEvent,
  ScrollViewProps as RNScrollViewProps,
  ViewProps,
} from 'react-native';
import { Keyboard, Platform, StyleSheet, TextInput, View } from 'react-native';

import {
  JSResponderContext,
  setKeyboardVisibility,
} from '../scrollViewInterop';

// The listeners are shared by every mounted ScrollView, so attach/detach is
// reference-counted: we subscribe on the first interceptor and tear down only
// once the last one unmounts.
let keyboardTrackerRefCount = 0;
let keyboardTrackerSubscriptions: EmitterSubscription[] = [];

function keyboardIsOpen(height: number | undefined): boolean {
  return height != null && height > 0;
}

function subscribeToKeyboardVisibility() {
  keyboardTrackerRefCount++;

  if (keyboardTrackerRefCount > 1 || Keyboard?.addListener == null) {
    return;
  }

  const setVisible = (event: KeyboardEvent) => {
    setKeyboardVisibility(keyboardIsOpen(event.endCoordinates?.height));
  };
  const setHidden = () => {
    setKeyboardVisibility(false);
  };

  // Seed from the current keyboard metrics in case it is already open when the
  // first ScrollView mounts (mirrors ScrollView seeding from Keyboard.metrics()).
  setKeyboardVisibility(keyboardIsOpen(Keyboard.metrics?.()?.height));

  keyboardTrackerSubscriptions = [
    Keyboard.addListener('keyboardDidShow', setVisible),
    Keyboard.addListener('keyboardWillShow', setVisible),
    Keyboard.addListener('keyboardDidHide', setHidden),
  ];
}

function unsubscribeFromKeyboardVisibility() {
  keyboardTrackerRefCount--;

  if (keyboardTrackerRefCount > 0) {
    return;
  }

  for (const subscription of keyboardTrackerSubscriptions) {
    subscription.remove();
  }
  keyboardTrackerSubscriptions = [];
  setKeyboardVisibility(false);
}

type ScrollViewResponderInterceptorProps = PropsWithChildren<{
  keyboardShouldPersistTaps?: RNScrollViewProps['keyboardShouldPersistTaps'];
  disableScrollViewPanResponder?: RNScrollViewProps['disableScrollViewPanResponder'];
  // Equivalent of RN's `_observedScrollSinceBecomingResponder`. Owned by the
  // ScrollView, as it also has to be set from its own `onScrollBeginDrag`.
  observedScrollSinceBecomingResponder: RefObject<boolean>;
}>;

// Mirrors ScrollView's `_keyboardIsDismissible` + `_softKeyboardIsDetached`
// (react-native/Libraries/Components/ScrollView/ScrollView.js) using only
// public API.
function keyboardIsDismissible(): boolean {
  const currentlyFocusedInput = TextInput.State.currentlyFocusedInput();
  if (currentlyFocusedInput == null) {
    return false;
  }

  const metrics = Keyboard.metrics?.();

  const softKeyboardMayBeOpen =
    metrics != null ||
    (Platform.OS === 'android' && Number(Platform.Version) < 30);

  const softKeyboardIsDetached = metrics != null && metrics.height === 0;

  return softKeyboardMayBeOpen && !softKeyboardIsDetached;
}

// In 'handled' mode, consumes RNGH-marked responder events so handled taps
// don't dismiss the keyboard (see the PR #4158 discussion), and reimplements
// RN ScrollView's own 'handled' dismissal, which GH ScrollView turns off via
// `disableScrollViewPanResponder`. The wrapper sits ABOVE the ScrollView so
// its children stay untouched for `stickyHeaderIndices` (#4328).
// https://github.com/software-mansion/react-native-gesture-handler/pull/4158#issuecomment-4431632964
export const ScrollViewResponderProvider = ({
  children,
  keyboardShouldPersistTaps,
  disableScrollViewPanResponder,
  observedScrollSinceBecomingResponder,
}: ScrollViewResponderInterceptorProps) => {
  const isRNGHResponderEvent = useRef(false);
  const claimedForKeyboardDismissal = useRef(false);
  const isTouching = useRef(false);
  const contextValue = useMemo(
    () => ({ isRNGHResponderEvent, keyboardShouldPersistTaps }),
    [isRNGHResponderEvent, keyboardShouldPersistTaps]
  );

  useEffect(() => {
    subscribeToKeyboardVisibility();
    return () => unsubscribeFromKeyboardVisibility();
  }, []);

  const resetRNGHResponderEvent = useCallback(() => {
    isRNGHResponderEvent.current = false;
    return false;
  }, []);

  const handleStartShouldSetResponder = useCallback(
    (event: GestureResponderEvent) => {
      observedScrollSinceBecomingResponder.current = false;

      if (isRNGHResponderEvent.current) {
        // Claim marked events so outer keyboard-dismissing responders can't —
        // release does nothing and the keyboard stays open.
        isRNGHResponderEvent.current = false;
        claimedForKeyboardDismissal.current = false;
        return true;
      }

      // Unhandled tap — claim to dismiss the keyboard on release, like RN
      // ScrollView's 'handled' claim would.
      const shouldClaim =
        keyboardIsDismissible() &&
        event.target !== TextInput.State.currentlyFocusedInput();
      claimedForKeyboardDismissal.current = shouldClaim;
      return shouldClaim;
    },
    [observedScrollSinceBecomingResponder]
  );

  // `disableScrollViewPanResponder` also drops RN's scroll claim, which is what
  // terminates a child's press once the list scrolls (#4677). Mirrored here,
  // touch-gated like RN's `_isTouching` so momentum scrolls can't claim.
  const handleTouchStart = useCallback(() => {
    isTouching.current = true;
  }, []);

  const handleTouchEnd = useCallback((event: GestureResponderEvent) => {
    isTouching.current = event.nativeEvent.touches.length !== 0;
  }, []);

  const handleTouchCancel = useCallback(() => {
    isTouching.current = false;
  }, []);

  // Not called when the wrapper already is the responder (React doesn't ask the
  // current one), e.g. after it claimed the touch start to dismiss the keyboard.
  // `onScrollBeginDrag` of the ScrollView covers that case (#4732).
  const handleScrollShouldSetResponder = useCallback(() => {
    if (!isTouching.current) {
      return false;
    }
    observedScrollSinceBecomingResponder.current = true;
    return true;
  }, [observedScrollSinceBecomingResponder]);

  // Like RN: once the list moved, don't hand the touch to an ancestor.
  const handleResponderTerminationRequest = useCallback(
    () => !observedScrollSinceBecomingResponder.current,
    [observedScrollSinceBecomingResponder]
  );

  const handleResponderRelease = useCallback(
    (event: GestureResponderEvent) => {
      const observedScroll = observedScrollSinceBecomingResponder.current;
      observedScrollSinceBecomingResponder.current = false;
      if (!claimedForKeyboardDismissal.current) {
        return;
      }
      claimedForKeyboardDismissal.current = false;

      const currentlyFocusedInput = TextInput.State.currentlyFocusedInput();
      if (
        !observedScroll &&
        currentlyFocusedInput != null &&
        keyboardIsDismissible() &&
        event.target !== currentlyFocusedInput
      ) {
        TextInput.State.blurTextInput(currentlyFocusedInput);
      }
    },
    [observedScrollSinceBecomingResponder]
  );

  // A native scroll taking over terminates the JS responder — mirror RN's
  // `_observedScrollSinceBecomingResponder` guard by skipping the dismissal.
  const handleResponderTerminate = useCallback(() => {
    claimedForKeyboardDismissal.current = false;
    observedScrollSinceBecomingResponder.current = false;
  }, [observedScrollSinceBecomingResponder]);

  const isHandledMode = keyboardShouldPersistTaps === 'handled';
  // A caller opting out of RN's pan responder keeps that opt-out here too.
  const claimsOnScroll =
    isHandledMode && disableScrollViewPanResponder !== true;

  // Works on any host view but is missing from RN's `ViewProps` type.
  const scrollProps = claimsOnScroll
    ? ({
        onScrollShouldSetResponder: handleScrollShouldSetResponder,
      } as ViewProps)
    : undefined;

  return (
    <JSResponderContext value={contextValue}>
      <View
        collapsable={false}
        pointerEvents="box-none"
        style={styles.logicalResponder}
        onStartShouldSetResponderCapture={
          isHandledMode ? resetRNGHResponderEvent : undefined
        }
        onStartShouldSetResponder={
          isHandledMode ? handleStartShouldSetResponder : undefined
        }
        onTouchStart={claimsOnScroll ? handleTouchStart : undefined}
        onTouchEnd={claimsOnScroll ? handleTouchEnd : undefined}
        onTouchCancel={claimsOnScroll ? handleTouchCancel : undefined}
        {...scrollProps}
        onResponderTerminationRequest={
          claimsOnScroll ? handleResponderTerminationRequest : undefined
        }
        onResponderRelease={isHandledMode ? handleResponderRelease : undefined}
        onResponderTerminate={
          isHandledMode ? handleResponderTerminate : undefined
        }>
        {children}
      </View>
    </JSResponderContext>
  );
};

const styles = StyleSheet.create({
  logicalResponder: {
    display: 'contents',
  },
});
