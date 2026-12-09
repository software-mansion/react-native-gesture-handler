import * as React from 'react';
import type { FlatListProps } from 'react-native';
import {
  FlatList as RNFlatList,
  ScrollView as RNScrollView,
  Switch as RNSwitch,
  TextInput as RNTextInput,
  View,
} from 'react-native';

import createNativeWrapper from '../createNativeWrapper';
import { GestureDetectorType } from '../detectors';
import { registerNativeWrappers } from '../nativeWrapperGuard';

export const ScrollView = createNativeWrapper(
  RNScrollView,
  {
    disallowInterruption: false,
  },
  GestureDetectorType.Intercepting
);

export const Switch = createNativeWrapper(RNSwitch, {
  shouldCancelWhenOutside: false,
  shouldActivateOnStart: true,
  disallowInterruption: true,
});

export const TextInput = createNativeWrapper(RNTextInput);

// eslint-disable-next-line @typescript-eslint/no-redeclare
export type TextInput = typeof TextInput & RNTextInput;

export const DrawerLayoutAndroid = () => {
  console.warn('DrawerLayoutAndroid is not supported on web!');
  return <View />;
};

// RefreshControl is implemented as a functional component, rendering a View
// NativeViewGestureHandler needs to set a ref on its child, which cannot be done
// on functional components
export const RefreshControl = createNativeWrapper(View);

export const FlatList = <ItemT,>(
  props: FlatListProps<ItemT> & { ref?: React.Ref<RNFlatList<ItemT> | null> }
) => (
  <RNFlatList
    {...props}
    renderScrollComponent={(scrollProps) => <ScrollView {...scrollProps} />}
  />
);

// eslint-disable-next-line @typescript-eslint/no-redeclare
export type FlatList<ItemT = any> = typeof FlatList & RNFlatList<ItemT>;

registerNativeWrappers({
  ScrollView,
  FlatList,
  Switch,
  TextInput,
  RefreshControl,
});
