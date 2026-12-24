import type {
  AccessibilityProps,
  Insets,
  PressableAndroidRippleConfig as RNPressableAndroidRippleConfig,
  PressableStateCallbackType as RNPressableStateCallbackType,
  StyleProp,
  View,
  ViewProps,
  ViewStyle,
} from 'react-native';

import type { AnyGesture } from '../../v3/types';
import type { RelationPropType } from '../utils';

export type PressableDimensions = { width: number; height: number };

export type PressableStateCallbackType = RNPressableStateCallbackType;
export type PressableAndroidRippleConfig = RNPressableAndroidRippleConfig;

export type InnerPressableEvent = {
  changedTouches: InnerPressableEvent[];
  identifier: number;
  locationX: number;
  locationY: number;
  pageX: number;
  pageY: number;
  target: number;
  timestamp: number;
  touches: InnerPressableEvent[];
  force?: number | undefined;
};

export type PressableEvent = { nativeEvent: InnerPressableEvent };

export interface LegacyPressableProps
  extends Omit<CommonPressableProps, 'needsOffscreenAlphaCompositing'> {
  /**
   * A gesture object or an array of gesture objects containing the configuration and callbacks to be
   * used with the Pressable's gesture handlers.
   */
  simultaneousWithExternalGesture?: RelationPropType | undefined;

  /**
   * A gesture object or an array of gesture objects containing the configuration and callbacks to be
   * used with the Pressable's gesture handlers.
   */
  requireExternalGestureToFail?: RelationPropType | undefined;

  /**
   * A gesture object or an array of gesture objects containing the configuration and callbacks to be
   * used with the Pressable's gesture handlers.
   */
  blocksExternalGesture?: RelationPropType | undefined;
}

export interface PressableProps extends CommonPressableProps {
  /**
   * A gesture object or an array of gesture objects containing the configuration and callbacks to be
   * used with the Pressable's gesture handlers.
   */
  simultaneousWith?: AnyGesture | AnyGesture[] | undefined;

  /**
   * A gesture object or an array of gesture objects containing the configuration and callbacks to be
   * used with the Pressable's gesture handlers.
   */
  requireToFail?: AnyGesture | AnyGesture[] | undefined;

  /**
   * A gesture object or an array of gesture objects containing the configuration and callbacks to be
   * used with the Pressable's gesture handlers.
   */
  block?: AnyGesture | AnyGesture[] | undefined;

  /**
   * When the platform deferred the press, `onPressOut` is held so a quick tap keeps `pressed` for
   * at least 130 ms, like React Native's `minPressDuration`. `onPress` is not delayed and may
   * precede `onPressOut` on such taps. Set to `true` to call `onPressOut` as soon as the press ends
   * instead. By default set to false. Has no effect on web or when any of `simultaneousWith`,
   * `requireToFail` or `block` is passed.
   */
  immediatePressOut?: boolean | undefined;
}

interface CommonPressableProps
  extends AccessibilityProps,
    Omit<ViewProps, 'children' | 'style' | 'hitSlop'> {
  /**
   * Called when pointer is hovering over the element.
   */
  onHoverIn?: null | ((event: PressableEvent) => void) | undefined;

  /**
   * Called when pointer stops hovering over the element.
   */
  onHoverOut?: null | ((event: PressableEvent) => void) | undefined;

  /**
   * Called when a single tap gesture is detected.
   */
  onPress?: null | ((event: PressableEvent) => void) | undefined;

  /**
   * Called when a touch is engaged before `onPress`.
   */
  onPressIn?: null | ((event: PressableEvent) => void) | undefined;

  /**
   * Called when a touch is released before `onPress`.
   */
  onPressOut?: null | ((event: PressableEvent) => void) | undefined;

  /**
   * Called immediately after pointer has been down for at least `delayLongPress` milliseconds (`500` ms by default).
   */
  onLongPress?: null | ((event: PressableEvent) => void) | undefined;

  /**
   * A reference to the pressable element.
   */
  ref?: React.Ref<React.ComponentRef<typeof View>> | undefined;

  /**
   * Either children or a render prop that receives a boolean reflecting whether
   * the component is currently pressed.
   */
  children?:
    | React.ReactNode
    | ((state: PressableStateCallbackType) => React.ReactNode);

  /**
   * Whether a press gesture can be interrupted by a parent gesture such as a
   * scroll event. Defaults to true.
   */
  cancelable?: null | boolean | undefined;

  /**
   * Duration to wait after hover in before calling `onHoverIn`.
   * @platform web macos
   *
   * NOTE: not present in RN docs
   */
  delayHoverIn?: number | null | undefined;

  /**
   * Duration to wait after hover out before calling `onHoverOut`.
   * @platform web macos
   *
   * NOTE: not present in RN docs
   */
  delayHoverOut?: number | null | undefined;

  /**
   * Duration (in milliseconds) from `onPressIn` before `onLongPress` is called. Default value is `500` ms.
   */
  delayLongPress?: null | number | undefined;

  /**
   * Whether the press behavior is disabled.
   */
  disabled?: null | boolean | undefined;

  /**
   * Additional distance outside of this view in which a press is detected.
   */
  hitSlop?: null | Insets | number | undefined;

  /**
   * Additional distance outside of this view in which a touch is considered a
   * press before `onPressOut` is triggered.
   */
  pressRetentionOffset?: null | Insets | number | undefined;

  /**
   * If true, doesn't play system sound on touch.
   * @platform android
   */
  android_disableSound?: null | boolean | undefined;

  /**
   * Enables the Android ripple effect and configures its color.
   * @platform android
   */
  android_ripple?: null | PressableAndroidRippleConfig | undefined;

  /**
   * Used only for documentation or testing (e.g. snapshot testing).
   */
  testOnly_pressed?: null | boolean | undefined;

  /**
   * Either view styles or a function that receives a boolean reflecting whether
   * the component is currently pressed and returns view styles.
   */
  style?:
    | StyleProp<ViewStyle>
    | ((state: PressableStateCallbackType) => StyleProp<ViewStyle>);

  /**
   * Duration (in milliseconds) to wait after press down before calling onPressIn.
   */
  unstable_pressDelay?: number | undefined;

  /**
   * @deprecated This property is no longer used, and will be removed in the future.
   */
  dimensionsAfterResize?: PressableDimensions | undefined;
}
