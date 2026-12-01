import type { ExamplesSection } from '../common';
import EmptyExample from '../empty';
import CameraExample from './complicated/camera';
import ChatHeadsExample from './complicated/chat_heads';
import LockExample from './complicated/lock';
import TransformationsExample from './complicated/transformations';
import VelocityExample from './complicated/velocity_test';
import ButtonUnderlayExample from './components/button_underlay';
import ButtonsExample from './components/buttons';
import ReanimatedDrawerLayout from './components/drawer';
import FlatListExample from './components/flatlist';
import ScrollViewExample from './components/scrollview';
import Swipeable from './components/swipeable/index';
import SwitchTextInputExample from './components/switchAndInput';
import TouchableExample from './components/touchable';
import TouchableStressExample from './components/touchable_stress';
import ContextMenuExample from './hover_mouse/context_menu';
import HoverPositioningExample from './hover_mouse/hover';
import HoverableIconsExample from './hover_mouse/hoverable_icons';
import MouseButtonsExample from './hover_mouse/mouse_buttons';
import StylusDataExample from './hover_mouse/stylus_data';
import AnimatedExample from './showcase/animated';
import BottomSheetExample from './showcase/bottom_sheet';
import GalleryExample from './showcase/gallery';
import NestedTextExample from './showcase/nested_text/nested_text';
import OverlapExample from './showcase/overlap';
import SharedValueExample from './showcase/shared_value';
import StateManagerExample from './showcase/state_manager';
import SvgExample from './showcase/svg';
import TimerExample from './showcase/timer';
import FlingExample from './simple/fling';
import HoverExample from './simple/hover';
import LongPressExample from './simple/longPress';
import PanExample from './simple/pan';
import PinchExample from './simple/pinch';
import RotationExample from './simple/rotation';
import TapExample from './simple/tap';
import ButtonChildOrderExample from './tests/buttonChildOrder';
import KeyboardActivationExample from './tests/keyboardActivation';
import KeyboardShouldPersistTapsExample from './tests/keyboardShouldPersistTaps';
import NativeInterceptCancellationExample from './tests/nativeInterceptCancellation';
import NestedPressablesExample from './tests/nestedPressables';
import NestedRootViewExample from './tests/nestedRootView';
import NestedTouchablesExample from './tests/nestedTouchables';
import PointerTypeExample from './tests/pointerType';
import PressableExample from './tests/pressable';
import ReattachingExample from './tests/reattaching';
import RectButtonExample from './tests/rectButton';
import RNResponderCancellationExample from './tests/rnResponderCancellation';
import TwoFingerPanExample from './tests/twoFingerPan';
import WebStylesResetExample from './tests/webStylesReset';

export const NEW_EXAMPLES: ExamplesSection[] = [
  {
    sectionTitle: 'Empty',
    data: [{ name: 'Empty Example', component: EmptyExample }],
  },
  {
    sectionTitle: 'Simple Gestures',
    data: [
      { name: 'Basic Fling', component: FlingExample },
      { name: 'Basic Tap', component: TapExample },
      { name: 'Basic LongPress', component: LongPressExample },
      { name: 'Basic Hover', component: HoverExample },
      { name: 'Basic Pinch', component: PinchExample },
      { name: 'Basic Rotation', component: RotationExample },
      { name: 'Basic Pan', component: PanExample },
    ],
  },
  {
    sectionTitle: 'Showcase',
    data: [
      { name: 'State Manager', component: StateManagerExample },
      { name: 'Svg', component: SvgExample },
      { name: 'Nested Text', component: NestedTextExample },
      { name: 'Shared Value', component: SharedValueExample },
      { name: 'Bottom Sheet', component: BottomSheetExample },
      { name: 'Overlap', component: OverlapExample },
      { name: 'Animated', component: AnimatedExample },
      { name: 'Timer', component: TimerExample },
      { name: 'Gallery', component: GalleryExample },
    ],
  },
  {
    sectionTitle: 'Hover and mouse',
    data: [
      { name: 'Stylus Data', component: StylusDataExample },
      {
        name: 'Context Menu',
        component: ContextMenuExample,
        unsupportedPlatforms: new Set(['android', 'ios', 'macos']),
      },
      { name: 'Hover Positioning', component: HoverPositioningExample },
      { name: 'Hoverable Icons', component: HoverableIconsExample },
      { name: 'Mouse Buttons', component: MouseButtonsExample },
    ],
  },
  {
    sectionTitle: 'Complicated',
    data: [
      { name: 'Lock', component: LockExample },
      { name: 'Velocity Test', component: VelocityExample },
      { name: 'Chat Heads', component: ChatHeadsExample },
      { name: 'Camera', component: CameraExample },
      { name: 'Transformations', component: TransformationsExample },
    ],
  },

  {
    sectionTitle: 'Components',
    data: [
      { name: 'FlatList example', component: FlatListExample },
      { name: 'ScrollView example', component: ScrollViewExample },
      { name: 'Buttons example', component: ButtonsExample },
      { name: 'Button underlay example', component: ButtonUnderlayExample },
      { name: 'Touchable example', component: TouchableExample },
      { name: 'Touchable stress test', component: TouchableStressExample },
      { name: 'Switch & TextInput', component: SwitchTextInputExample },
      { name: 'Reanimated Swipeable', component: Swipeable },
      { name: 'Reanimated Drawer Layout', component: ReanimatedDrawerLayout },
    ],
  },
  {
    sectionTitle: 'Tests',
    data: [
      { name: 'RectButton', component: RectButtonExample },
      { name: 'Two Finger Trackpad Pan', component: TwoFingerPanExample },
      {
        name: 'Web Styles Reset',
        component: WebStylesResetExample,
        unsupportedPlatforms: new Set(['android', 'ios', 'macos']),
      },
      { name: 'Pointer Type', component: PointerTypeExample },
      { name: 'Reattaching', component: ReattachingExample },
      { name: 'Modal with Nested Root View', component: NestedRootViewExample },
      { name: 'Nested pressables', component: NestedPressablesExample },
      { name: 'Nested touchables', component: NestedTouchablesExample },
      { name: 'Button child order', component: ButtonChildOrderExample },
      { name: 'Keyboard activation', component: KeyboardActivationExample },
      {
        name: 'Native intercept cancellation',
        component: NativeInterceptCancellationExample,
        unsupportedPlatforms: new Set(['ios', 'macos', 'web']),
      },
      { name: 'Pressable', component: PressableExample },
      {
        name: 'RN responder cancellation',
        component: RNResponderCancellationExample,
      },
      {
        name: 'Keyboard Should Persist Taps',
        component: KeyboardShouldPersistTapsExample,
      },
    ],
  },
];
