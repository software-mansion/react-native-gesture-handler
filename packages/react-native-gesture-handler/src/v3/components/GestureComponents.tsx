import type { PropsWithChildren, ReactElement } from 'react';
import React, { useRef, useState } from 'react';
import type {
  FlatListProps as RNFlatListProps,
  NativeScrollEvent,
  NativeSyntheticEvent,
  RefreshControlProps as RNRefreshControlProps,
  ScrollViewProps as RNScrollViewProps,
  SwitchProps as RNSwitchProps,
  TextInputProps as RNTextInputProps,
} from 'react-native';
import {
  FlatList as RNFlatList,
  RefreshControl as RNRefreshControl,
  ScrollView as RNScrollView,
  Switch as RNSwitch,
  TextInput as RNTextInput,
} from 'react-native';

import { ghQueueMicrotask } from '../../ghQueueMicrotask';
import createNativeWrapper from '../createNativeWrapper';
import { GestureDetectorType } from '../detectors';
import type { NativeGesture } from '../hooks/gestures/native/NativeTypes';
import { NativeWrapperProps } from '../hooks/utils';
import { registerNativeWrappers } from '../nativeWrapperGuard';
import type { NativeWrapperProperties } from '../types/NativeWrapperType';
import { ScrollViewResponderProvider } from './ScrollViewResponderInterceptor';

export const RefreshControl: React.ComponentType<
  RNRefreshControlProps &
    NativeWrapperProperties<React.ComponentRef<typeof RNRefreshControl> | null>
> = createNativeWrapper<
  React.ComponentRef<typeof RNRefreshControl>,
  RNRefreshControlProps
>(
  RNRefreshControl,
  {
    disallowInterruption: true,
    shouldCancelWhenOutside: false,
  },
  GestureDetectorType.Virtual,
  // On Android it is the parent of the whole list, so it must not mark taps
  false
);

// eslint-disable-next-line @typescript-eslint/no-redeclare
export type RefreshControl = typeof RefreshControl & RNRefreshControl;

const GHScrollView = createNativeWrapper<
  React.ComponentRef<typeof RNScrollView>,
  PropsWithChildren<RNScrollViewProps>
>(
  RNScrollView,
  {
    disallowInterruption: true,
    shouldCancelWhenOutside: false,
  },
  GestureDetectorType.Intercepting
);

export const ScrollView = (
  props: RNScrollViewProps &
    NativeWrapperProperties<React.ComponentRef<typeof RNScrollView> | null>
) => {
  const {
    children,
    refreshControl,
    onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER,
    keyboardShouldPersistTaps,
    onScrollBeginDrag,
    ...rest
  } = props;

  const observedScrollSinceBecomingResponder = useRef(false);

  const [scrollGesture, setScrollGesture] = useState<NativeGesture | null>(
    null
  );

  const updateGesture = (gesture: NativeGesture) => {
    ghQueueMicrotask(() => {
      if (!scrollGesture || scrollGesture.handlerTag !== gesture.handlerTag) {
        setScrollGesture(gesture);
        onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER?.(gesture);
      }
    });
  };

  const handleScrollBeginDrag = (
    event: NativeSyntheticEvent<NativeScrollEvent>
  ) => {
    observedScrollSinceBecomingResponder.current = true;
    onScrollBeginDrag?.(event);
  };

  return (
    <ScrollViewResponderProvider
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      disableScrollViewPanResponder={rest.disableScrollViewPanResponder}
      observedScrollSinceBecomingResponder={
        observedScrollSinceBecomingResponder
      }>
      <GHScrollView
        {...rest}
        ref={props.ref}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        onScrollBeginDrag={
          keyboardShouldPersistTaps === 'handled'
            ? handleScrollBeginDrag
            : onScrollBeginDrag
        }
        // In 'handled' mode the provider above owns the keyboard dismissal, so
        // RN's own responder claim is disabled to let unclaimed taps bubble up
        // to it. Children stay untouched for `stickyHeaderIndices` (#4328).
        disableScrollViewPanResponder={
          keyboardShouldPersistTaps === 'handled'
            ? true
            : rest.disableScrollViewPanResponder
        }
        onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER={updateGesture}
        // @ts-ignore we don't pass `refreshing` prop as we only want to override the ref
        refreshControl={
          refreshControl
            ? React.cloneElement(
                refreshControl,
                // @ts-ignore block exists (on our RefreshControl)
                scrollGesture ? { block: scrollGesture } : {}
              )
            : undefined
        }>
        {children}
      </GHScrollView>
    </ScrollViewResponderProvider>
  );
};

// eslint-disable-next-line @typescript-eslint/no-redeclare
export type ScrollView = typeof ScrollView & RNScrollView;

export const Switch: React.ComponentType<
  RNSwitchProps &
    NativeWrapperProperties<React.ComponentRef<typeof RNSwitch> | null>
> = createNativeWrapper<React.ComponentRef<typeof RNSwitch>, RNSwitchProps>(
  RNSwitch,
  {
    shouldCancelWhenOutside: false,
    shouldActivateOnStart: true,
    disallowInterruption: true,
  }
);

// eslint-disable-next-line @typescript-eslint/no-redeclare
export type Switch = typeof Switch & RNSwitch;

export const TextInput: React.ComponentType<
  RNTextInputProps &
    NativeWrapperProperties<React.ComponentRef<typeof RNTextInput> | null>
> = createNativeWrapper<
  React.ComponentRef<typeof RNTextInput>,
  RNTextInputProps
>(RNTextInput);

// eslint-disable-next-line @typescript-eslint/no-redeclare
export type TextInput = typeof TextInput & RNTextInput;

export const FlatList = ((props) => {
  const {
    refreshControl,
    ref,
    onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER,
    ...rest
  } = props;

  const [scrollGesture, setScrollGesture] = useState<NativeGesture | null>(
    null
  );

  const updateGesture = (gesture: NativeGesture) => {
    ghQueueMicrotask(() => {
      if (!scrollGesture || scrollGesture.handlerTag !== gesture.handlerTag) {
        setScrollGesture(gesture);
        onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER?.(gesture);
      }
    });
  };

  const flatListProps = {};
  const scrollViewProps = {};

  for (const [propName, value] of Object.entries(rest)) {
    // @ts-ignore https://github.com/microsoft/TypeScript/issues/26255
    if (NativeWrapperProps.has(propName)) {
      // @ts-ignore - this function cannot have generic type so we have to ignore this error
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      scrollViewProps[propName] = value;
    } else {
      // @ts-ignore - this function cannot have generic type so we have to ignore this error
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      flatListProps[propName] = value;
    }
  }

  return (
    // @ts-ignore - this function cannot have generic type so we have to ignore this error
    <RNFlatList
      ref={ref}
      {...flatListProps}
      renderScrollComponent={(scrollProps) => (
        <ScrollView
          onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER={updateGesture}
          {...{
            ...scrollProps,
            ...scrollViewProps,
          }}
        />
      )}
      // @ts-ignore we don't pass `refreshing` prop as we only want to override the ref
      refreshControl={
        refreshControl
          ? React.cloneElement(
              refreshControl,
              // @ts-ignore block exists (on our RefreshControl)
              scrollGesture ? { block: scrollGesture } : {}
            )
          : undefined
      }
    />
  );
}) as <ItemT = any>(
  props: PropsWithChildren<
    Omit<RNFlatListProps<ItemT>, 'renderScrollComponent' | 'ref'> &
      NativeWrapperProperties<RNFlatList<ItemT> | null>
  >
) => ReactElement | null;

// eslint-disable-next-line @typescript-eslint/no-redeclare
export type FlatList<ItemT = any> = typeof FlatList & RNFlatList<ItemT>;

registerNativeWrappers({
  ScrollView,
  FlatList,
  Switch,
  TextInput,
  RefreshControl,
});
