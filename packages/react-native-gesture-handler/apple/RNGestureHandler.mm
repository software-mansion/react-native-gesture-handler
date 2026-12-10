#import "RNGestureHandler.h"
#import "RNManualActivationRecognizer.h"

#import "Handlers/RNNativeViewHandler.h"

#if !TARGET_OS_OSX
#import <UIKit/UIGestureRecognizerSubclass.h>
#import <UIKit/UIPanGestureRecognizer.h>
#endif

#import <React/UIView+React.h>

#import <React/RCTEnhancedScrollView.h>
#import <React/RCTParagraphComponentView.h>
#import <React/RCTScrollViewComponentView.h>

@implementation UIGestureRecognizer (GestureHandler)

- (RNGestureHandler *)gestureHandler
{
  id delegate = self.delegate;
  if ([delegate isKindOfClass:[RNGestureHandler class]]) {
    return (RNGestureHandler *)delegate;
  }
  return nil;
}

@end

typedef struct RNGHHitSlop {
  CGFloat top, left, bottom, right, width, height;
} RNGHHitSlop;

static RNGHHitSlop RNGHHitSlopEmpty = {NAN, NAN, NAN, NAN, NAN, NAN};

// `hitSlop` reaches the native side already normalized by JS into
// `[left, top, right, bottom, width, height]`, where `null` marks an unspecified edge.
typedef NS_ENUM(NSUInteger, RNGHHitSlopIndex) {
  RNGHHitSlopIndexLeft = 0,
  RNGHHitSlopIndexTop,
  RNGHHitSlopIndexRight,
  RNGHHitSlopIndexBottom,
  RNGHHitSlopIndexWidth,
  RNGHHitSlopIndexHeight,
  RNGHHitSlopIndexCount,
};

static CGFloat RNGHHitSlopEdge(NSArray *hitSlop, RNGHHitSlopIndex index)
{
  id value = hitSlop[index];
  return [value isKindOfClass:[NSNumber class]] ? [value doubleValue] : NAN;
}

#define RNGH_HIT_SLOP_IS_SET(hitSlop) \
  (!isnan(hitSlop.left) || !isnan(hitSlop.right) || !isnan(hitSlop.top) || !isnan(hitSlop.bottom))
#define RNGH_HIT_SLOP_INSET(key) (isnan(hitSlop.key) ? 0. : hitSlop.key)

CGRect RNGHHitSlopInsetRect(CGRect rect, RNGHHitSlop hitSlop)
{
  rect.origin.x -= RNGH_HIT_SLOP_INSET(left);
  rect.origin.y -= RNGH_HIT_SLOP_INSET(top);

  if (!isnan(hitSlop.width)) {
    if (!isnan(hitSlop.right)) {
      rect.origin.x = rect.size.width - hitSlop.width + RNGH_HIT_SLOP_INSET(right);
    }
    rect.size.width = hitSlop.width;
  } else {
    rect.size.width += (RNGH_HIT_SLOP_INSET(left) + RNGH_HIT_SLOP_INSET(right));
  }
  if (!isnan(hitSlop.height)) {
    if (!isnan(hitSlop.bottom)) {
      rect.origin.y = rect.size.height - hitSlop.height + RNGH_HIT_SLOP_INSET(bottom);
    }
    rect.size.height = hitSlop.height;
  } else {
    rect.size.height += (RNGH_HIT_SLOP_INSET(top) + RNGH_HIT_SLOP_INSET(bottom));
  }
  return rect;
}

static NSHashTable<RNGestureHandler *> *allGestureHandlers;

@implementation RNGestureHandler {
  RNGestureHandlerPointerTracker *_pointerTracker;
  RNGestureHandlerState _state;
  RNManualActivationRecognizer *_manualActivationRecognizer;
  NSArray<NSNumber *> *_handlersToWaitFor;
  NSArray<NSNumber *> *_handlersThatShouldWait;
  NSArray<NSNumber *> *_simultaneousHandlers;
  RNGHHitSlop _hitSlop;
  uint16_t _eventCoalescingKey;
}

- (instancetype)initWithTag:(NSNumber *)tag
{
  if ((self = [super init])) {
    _pointerTracker = [[RNGestureHandlerPointerTracker alloc] initWithGestureHandler:self];
    _tag = tag;
    _lastState = RNGestureHandlerStateUndetermined;
    _hitSlop = RNGHHitSlopEmpty;
    _state = RNGestureHandlerStateBegan;
    _manualActivationRecognizer = nil;

    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
      allGestureHandlers = [NSHashTable weakObjectsHashTable];
    });

    [allGestureHandlers addObject:self];
  }
  return self;
}

- (void)resetConfig
{
  // Only the stored value is reset here. The recognizer is synced once the new config is applied,
  // see `syncRecognizerEnabled`.
  _enabled = YES;
  self.testID = nil;
  _manualActivation = NO;
  _shouldCancelWhenOutside = NO;
  _cancelsJSResponder = YES;
  _hitSlop = RNGHHitSlopEmpty;
  _needsPointerData = NO;
  _dispatchesAnimatedEvents = NO;
  _dispatchesReanimatedEvents = NO;
#if !TARGET_OS_OSX
  _recognizer.cancelsTouchesInView = YES;
#endif
}

- (void)setConfig:(NSDictionary *)config
{
  [self resetConfig];
  [self updateConfig:config];
  [self syncManualActivationRecognizer];
}

- (void)updateConfig:(NSDictionary *)config
{
  id prop = config[@"enabled"];
  if (prop != nil) {
    _enabled = [RCTConvert BOOL:prop];
  }

  prop = config[@"testID"];
  if (prop != nil) {
    self.testID = [RCTConvert NSString:prop];
  }

  prop = config[@"shouldCancelWhenOutside"];
  if (prop != nil) {
    _shouldCancelWhenOutside = [RCTConvert BOOL:prop];
  }

#if !TARGET_OS_OSX
  prop = config[@"cancelsTouchesInView"];
  if (prop != nil) {
    _recognizer.cancelsTouchesInView = [RCTConvert BOOL:prop];
  }
#endif

  prop = config[@"needsPointerData"];
  if (prop != nil) {
    _needsPointerData = [RCTConvert BOOL:prop];
  }

  prop = config[@"dispatchesAnimatedEvents"];
  if (prop != nil) {
    _dispatchesAnimatedEvents = [RCTConvert BOOL:prop];
  }

  prop = config[@"dispatchesReanimatedEvents"];
  if (prop != nil) {
    _dispatchesReanimatedEvents = [RCTConvert BOOL:prop];
  }

  prop = config[@"manualActivation"];
  if (prop != nil) {
    self.manualActivation = [RCTConvert BOOL:prop];
  }

  prop = config[@"cancelsJSResponder"];
  if (prop != nil) {
    _cancelsJSResponder = [RCTConvert BOOL:prop];
  }

  // A cleared hit slop arrives as six unset slots rather than as `null`, because the TurboModule
  // bridge drops null-valued keys on this platform. A missing key still means the property was not
  // part of this update, and leaves the previous value alone.
  prop = config[@"hitSlop"];
  if ([prop isKindOfClass:[NSNumber class]]) {
    // A uniform hit slop stays a plain number on the wire, skipping the array wrapper.
    _hitSlop = RNGHHitSlopEmpty;
    _hitSlop.left = _hitSlop.right = _hitSlop.top = _hitSlop.bottom = [prop doubleValue];
  } else if ([prop isKindOfClass:[NSArray class]]) {
    _hitSlop.left = RNGHHitSlopEdge(prop, RNGHHitSlopIndexLeft);
    _hitSlop.top = RNGHHitSlopEdge(prop, RNGHHitSlopIndexTop);
    _hitSlop.right = RNGHHitSlopEdge(prop, RNGHHitSlopIndexRight);
    _hitSlop.bottom = RNGHHitSlopEdge(prop, RNGHHitSlopIndexBottom);
    _hitSlop.width = RNGHHitSlopEdge(prop, RNGHHitSlopIndexWidth);
    _hitSlop.height = RNGHHitSlopEdge(prop, RNGHHitSlopIndexHeight);
  } else if (prop != nil) {
    _hitSlop = RNGHHitSlopEmpty;
  }

  [self syncRecognizerEnabled];
}

- (void)updateRelations:(NSDictionary *)relations
{
  _handlersToWaitFor = [RCTConvert NSNumberArray:relations[@"waitFor"]];
  _simultaneousHandlers = [RCTConvert NSNumberArray:relations[@"simultaneousHandlers"]];
  _handlersThatShouldWait = [RCTConvert NSNumberArray:relations[@"blocksHandlers"]];
}

- (void)setEnabled:(BOOL)enabled
{
  _enabled = enabled;
  self.recognizer.enabled = enabled;
}

// Disabling an active recognizer cancels it synchronously, and the cancellation event is sent right away.
// The recognizer is therefore synced at the end of `updateConfig:`, once `dispatchesAnimatedEvents` and
// `dispatchesReanimatedEvents` hold their new values, so that the event reaches the right handler type.
- (void)syncRecognizerEnabled
{
  if (self.recognizer.enabled != _enabled) {
    self.recognizer.enabled = _enabled;
  }
}

- (void)setCurrentPointerType:(RNGestureHandlerPointerType)pointerType
{
  _pointerType = pointerType;
}

#if !TARGET_OS_OSX
- (void)setCurrentPointerTypeForEvent:(UIEvent *)event
{
  // Use this recognizer's own touch (a Pencil first), not any touch in the event: with a palm or finger resting
  // elsewhere on the screen, `allTouches` holds it too and `anyObject` may pick it.
  UITouch *touch = nil;
  NSSet<UITouch *> *ownTouches = [event touchesForGestureRecognizer:_recognizer];
  for (UITouch *candidate in ownTouches) {
    if (candidate.type == UITouchTypePencil) {
      touch = candidate;
      break;
    }
  }
  if (touch == nil) {
    touch = [ownTouches anyObject] ?: [[event allTouches] anyObject];
  }

  switch (touch.type) {
    case UITouchTypeDirect:
      _pointerType = RNGestureHandlerTouch;
      break;
    case UITouchTypePencil:
      _pointerType = RNGestureHandlerStylus;
      break;
    case UITouchTypeIndirectPointer:
      _pointerType = RNGestureHandlerMouse;
      break;
    default:
      _pointerType = RNGestureHandlerOtherPointer;
      break;
  }
}
#else
- (void)setCurrentPointerTypeToMouse
{
  _pointerType = RNGestureHandlerMouse;
}
#endif

- (UITouchType)getPointerType
{
  return (UITouchType)_pointerType;
}

- (BOOL)usesNativeOrVirtualDetector
{
  return _actionType == RNGestureHandlerActionTypeNativeDetector ||
      _actionType == RNGestureHandlerActionTypeVirtualDetector;
}

- (BOOL)isViewParagraphComponent:(RNGHUIView *)view
{
  return [view isKindOfClass:[RCTParagraphComponentView class]];
}

/**
 * Recursively searches the view subtree rooted at `view` for any descendant whose
 * `touchEventEmitterAtPoint:` returns an emitter tag matching `virtualViewTag`.
 * `point` must be in `view`'s coordinate space.
 *
 * Most Fabric views inherit a base `touchEventEmitterAtPoint:` that returns their own emitter
 * (tag == their own reactTag). Views that render multiple logical children — like
 * `RCTParagraphComponentView` for inline text spans — override the method to return
 * per-child emitters, making them distinguishable by tag. This helper exploits that
 * property without hardcoding any specific view class.
 */
- (BOOL)isVirtualViewTag:(NSNumber *)virtualViewTag touchedAtPoint:(CGPoint)point inView:(RNGHUIView *)view
{
  if (!CGRectContainsPoint(view.bounds, point)) {
    return NO;
  }

  if ([view respondsToSelector:@selector(touchEventEmitterAtPoint:)]) {
    auto emitter = [(id<RCTTouchableComponentViewProtocol>)view touchEventEmitterAtPoint:point];
    if (emitter) {
      auto eventTarget = emitter->getEventTarget();
      if (eventTarget != nullptr && eventTarget->getTag() == [virtualViewTag intValue]) {
        return YES;
      }
    }
  }

  for (RNGHUIView *subview in view.subviews) {
    CGPoint pointInSubview = [view convertPoint:point toView:subview];
    if ([self isVirtualViewTag:virtualViewTag touchedAtPoint:pointInSubview inView:subview]) {
      return YES;
    }
  }

  return NO;
}

- (void)bindToView:(RNGHUIView *)view
{
  self.recognizer.delegate = self;

  // Starting from react-native 0.79 `RCTParagraphTextView` overrides `hitTest` method to return `nil`.
  // This results in native `UIGestureRecognizer` not responding to gestures.
  // To fix this issue, we attach recognizer to its parent, i.e. `RCTParagraphComponentView`.
  RNGHUIView *recognizerView = [self isViewParagraphComponent:view.superview] ? view.superview : view;

#if !TARGET_OS_OSX
  recognizerView.userInteractionEnabled = YES;
#endif

  [recognizerView addGestureRecognizer:self.recognizer];
  [self bindManualActivationToView:recognizerView];

  self.viewTag = view.reactTag;
}

- (void)unbindFromView
{
  // If the gesture is still in flight - e.g. the view is being unmounted mid-gesture - deliver
  // the final event now, while the recognizer is still attached and the target view is known.
  // Otherwise the onBegin/onFinalize and onActivate/onDeactivate guarantees would be broken
  // and `_lastState` would never be cleared by `reset`.
  if (self.recognizer.view != nil &&
      (_lastState == RNGestureHandlerStateBegan || _lastState == RNGestureHandlerStateActive)) {
    if ([self eventTagForRecognizer:self.recognizer] != nil) {
      [self handleGesture:self.recognizer
                  inState:_lastState == RNGestureHandlerStateActive ? RNGestureHandlerStateCancelled
                                                                    : RNGestureHandlerStateFailed];
    } else {
      // The event has no tag to be dispatched with, so it cannot be delivered on any path - reset
      // the bookkeeping so the handler doesn't stay in-flight forever.
      _lastState = RNGestureHandlerStateUndetermined;
      _state = RNGestureHandlerStateBegan;
    }
  }

  [self.recognizer.view removeGestureRecognizer:self.recognizer];
  self.recognizer.delegate = nil;

  self.hostDetectorView = nil;
  self.virtualViewTag = nil;
  self.viewTag = nil;
  self.taggedView = nil;

  [self unbindManualActivation];
}

- (RNGestureHandlerEventExtraData *)eventExtraData:(UIGestureRecognizer *)recognizer
{
#if TARGET_OS_OSX
  return [RNGestureHandlerEventExtraData forPosition:[recognizer locationInView:self.coordinateView]
                                withAbsolutePosition:[recognizer locationInView:recognizer.view.window.contentView]
                                 withNumberOfTouches:1
                                     withPointerType:RNGestureHandlerMouse];
#else
  return [RNGestureHandlerEventExtraData forPosition:[recognizer locationInView:self.coordinateView]
                                withAbsolutePosition:[recognizer locationInView:recognizer.view.window]
                                 withNumberOfTouches:recognizer.numberOfTouches
                                     withPointerType:_pointerType];
#endif
}

/**
 This method is used in `handleGesture` to choose appropriate view. `reactTag` in `RCTParagraphComponentView`
 is `nil`, therefore we want to use `reactTag` from `RCTParagraphTextView`.
 */
- (RNGHUIView *)chooseViewForInteraction:(UIGestureRecognizer *)recognizer
{
  return [self isViewParagraphComponent:recognizer.view] ? recognizer.view.subviews[0] : recognizer.view;
}

- (RNGHUIView *)coordinateView
{
  RNGHUIView *recognizerView = _recognizer.view;
  if ([self usesNativeOrVirtualDetector] && recognizerView == self.hostDetectorView &&
      recognizerView.subviews.count == 1) {
    return recognizerView.subviews[0];
  }
  return recognizerView;
}

- (BOOL)shouldSuppressActiveEvent:(RNGestureHandlerEventExtraData *)extraData
{
  return NO;
}

- (void)handleGesture:(UIGestureRecognizer *)recognizer
{
  [self handleGesture:recognizer fromReset:NO];
}

- (void)handleGesture:(UIGestureRecognizer *)recognizer fromReset:(BOOL)fromReset
{
  [self handleGesture:recognizer fromReset:fromReset fromManualStateChange:NO];
}

- (void)handleGesture:(UIGestureRecognizer *)recognizer
                fromReset:(BOOL)fromReset
    fromManualStateChange:(BOOL)fromManualStateChange
{
  // Don't dispatch state changes from undetermined when resetting handler. There will be no follow-up
  // since the handler is being reset, so these events are wrong.
  if (fromReset && _lastState == RNGestureHandlerStateUndetermined) {
    return;
  }

  // UIKit can invoke the action synchronously during removeGestureRecognizer:, after clearing view.
  // unbindFromView already finalizes the gesture while attached, therefore we can ignore the stale callback.
  if (recognizer.view == nil) {
    return;
  }

  RNGHUIView *view = [self chooseViewForInteraction:recognizer];

  // it may happen that the gesture recognizer is reset after it's been unbound from the view,
  // it that recognizer tried to send event, the app would crash because the target of the event
  // would be nil.
  if (view.reactTag == nil && _actionType != RNGestureHandlerActionTypeNativeDetector &&
      _actionType != RNGestureHandlerActionTypeVirtualDetector) {
    return;
  }

  _state = [self recognizerState];

  // When the state manager activates a handler it dispatches ACTIVE itself and sets the recognizer's
  // state to Began so that UIKit keeps driving it. UIKit delivers the action for that
  // programmatic transition asynchronously, so this method runs later with the recognizer in Began
  // while ACTIVE has already been sent. `sendEventsInState:` drops that stale event, but by then
  // `_state` (which touch events report) would have been overwritten. Keep the handler active instead.
  if (!fromReset && _state == RNGestureHandlerStateBegan && _lastState == RNGestureHandlerStateActive) {
    _state = RNGestureHandlerStateActive;
    return;
  }

  // From iOS 26.0 when recognizers are reset, their state is also changed to UIGestureRecognizerStatePossible.
  // This means that our logic that relies on sending events in `reset` methods doesn't work properly. The bug that
  // `onFinalize` was not send after `onBegin` happened because both recognizer states, `Began` and `Possible`, are
  // mapped to our internal `Began` state. Because of that, _lastState had the same value as `_state` and callbacks were
  // not triggered.
  //
  // While this solution is not great, we decided to check whether sending events was triggered from `reset` method.
  // This way we can detect double Began mapping by checking previous sent state and current state of recognizer.
  //
  // The same applies to gestures interrupted mid-flight, e.g. when the view is unmounted during an active
  // gesture the recognizer may be reset without its cancel action ever firing.
  // If the last sent state is not final, synthesize the missing final event so that the
  // `onBegin`/`onFinalize` and `onActivate`/`onDeactivate` guarantees hold.
  if (fromReset && self.recognizer.state == UIGestureRecognizerStatePossible) {
    if (_lastState == RNGestureHandlerStateBegan) {
      _state = RNGestureHandlerStateFailed;
    } else if (_lastState == RNGestureHandlerStateActive) {
      _state = RNGestureHandlerStateCancelled;
    } else {
      // The final event was already delivered; mapping Possible to Began here would emit a stray
      // BEGAN event after the gesture has finished.
      return;
    }
  }

  [self handleGesture:recognizer inState:_state fromManualStateChange:fromManualStateChange];
}

- (void)handleGesture:(UIGestureRecognizer *)recognizer inState:(RNGestureHandlerState)state
{
  [self handleGesture:recognizer inState:state fromManualStateChange:NO];
}

- (nullable NSNumber *)eventTagForRecognizer:(UIGestureRecognizer *)recognizer
{
  NSNumber *tag = [self chooseViewForInteraction:recognizer].reactTag;

  if (tag == nil && _actionType == RNGestureHandlerActionTypeNativeDetector) {
    tag = @(recognizer.view.tag);
  }

  if (_virtualViewTag != nil && _actionType == RNGestureHandlerActionTypeVirtualDetector) {
    tag = _virtualViewTag;
  }

  return tag;
}

- (void)handleGesture:(UIGestureRecognizer *)recognizer
                  inState:(RNGestureHandlerState)state
    fromManualStateChange:(BOOL)fromManualStateChange
{
  _state = state;

  RNGestureHandlerEventExtraData *eventData = [self eventExtraData:recognizer];

  if (state == RNGestureHandlerStateActive && [self shouldSuppressActiveEvent:eventData]) {
    return;
  }

  NSNumber *tag = [self eventTagForRecognizer:recognizer];

  react_native_assert(tag != nil && "Tag should be defined when dispatching an event");

  [self sendEventsInState:self.state
             forViewWithTag:tag
              withExtraData:eventData
      fromManualStateChange:fromManualStateChange];
}

- (RNGestureHandlerEventHandlerType)eventHandlerType
{
  return _dispatchesAnimatedEvents  ? RNGestureHandlerEventHandlerTypeAnimated
      : _dispatchesReanimatedEvents ? RNGestureHandlerEventHandlerTypeReanimated
                                    : RNGestureHandlerEventHandlerTypeJS;
}

- (void)sendEventsInState:(RNGestureHandlerState)state
           forViewWithTag:(nonnull NSNumber *)reactTag
            withExtraData:(RNGestureHandlerEventExtraData *)extraData
{
  [self sendEventsInState:state forViewWithTag:reactTag withExtraData:extraData fromManualStateChange:NO];
}

- (void)sendEventsInState:(RNGestureHandlerState)state
           forViewWithTag:(nonnull NSNumber *)reactTag
            withExtraData:(RNGestureHandlerEventExtraData *)extraData
    fromManualStateChange:(BOOL)fromManualStateChange
{
  if (state != _lastState) {
    // don't send change events from END to FAILED or CANCELLED, this may happen when gesture is ended in `onTouchesUp`
    // callback
    if (_lastState == RNGestureHandlerStateEnd &&
        (state == RNGestureHandlerStateFailed || state == RNGestureHandlerStateCancelled)) {
      return;
    }

    // Recognizers don't respect manually changing their state (that happens when we are activating handler
    // under custom conditions). If we send a custom event in state ACTIVE and the recognizer will later update its
    // state, we will end up sending ACTIVE->BEGAN and BEGAN->ACTIVE chain. To prevent this, we simply detect the first
    // weird state change and stop it (then we don't update _lastState), so the second call ends up without state change
    // and is fine.
    if (state == RNGestureHandlerStateBegan && _lastState == RNGestureHandlerStateActive) {
      return;
    }

    if (state == RNGestureHandlerStateEnd && _lastState == RNGestureHandlerStateUndetermined &&
        (fromManualStateChange || _manualActivation)) {
      _lastState = state;
      return;
    }

    if (state == RNGestureHandlerStateActive) {
      // Generate a unique coalescing-key each time the gesture-handler becomes active. All events will have
      // the same coalescing-key allowing RCTEventDispatcher to coalesce RNGestureHandlerEvents when events are
      // generated faster than they can be treated by JS thread
      static uint16_t nextEventCoalescingKey = 0;
      self->_eventCoalescingKey = nextEventCoalescingKey++;

    } else if (
        state == RNGestureHandlerStateEnd && _lastState != RNGestureHandlerStateActive && !fromManualStateChange &&
        !_manualActivation) {
      // Otherwise send activate state change event to preserve correct gesture flow
      RNGestureHandlerState prevSynthesizedState = _lastState;
      id event = [[RNGestureHandlerStateChange alloc] initWithReactTag:reactTag
                                                            handlerTag:_tag
                                                                 state:RNGestureHandlerStateActive
                                                             prevState:_lastState
                                                             extraData:extraData];
      [self sendEvent:event];
      _lastState = RNGestureHandlerStateActive;
      [self dispatchStateChange:RNGestureHandlerStateActive prevState:prevSynthesizedState extraData:extraData];
    }
    RNGestureHandlerState prevState = _lastState;
    id stateEvent = [[RNGestureHandlerStateChange alloc] initWithReactTag:reactTag
                                                               handlerTag:_tag
                                                                    state:state
                                                                prevState:_lastState
                                                                extraData:extraData];
    [self sendEvent:stateEvent];
    _lastState = state;
    [self dispatchStateChange:state prevState:prevState extraData:extraData];
  }

  if (state == RNGestureHandlerStateActive) {
    id touchEvent = [[RNGestureHandlerEvent alloc] initWithReactTag:reactTag
                                                         handlerTag:_tag
                                                              state:state
                                                          extraData:extraData
                                                     forHandlerType:[self eventHandlerType]
                                                      coalescingKey:self->_eventCoalescingKey];
    [self sendEvent:touchEvent];
    [self dispatchHandlerUpdate:extraData];
  }
}

- (void)dispatchStateChange:(RNGestureHandlerState)newState
                  prevState:(RNGestureHandlerState)prevState
                  extraData:(RNGestureHandlerEventExtraData *)extraData
{
  // no-op
}

- (void)dispatchHandlerUpdate:(RNGestureHandlerEventExtraData *)extraData
{
  // no-op
}

- (RNGHUIView *)findViewForEvents
{
  return [self usesNativeOrVirtualDetector] ? self.hostDetectorView : self.recognizer.view;
}

- (void)sendEvent:(RNGestureHandlerStateChange *)event
{
  [self.emitter sendEvent:event
           withActionType:self.actionType
           forHandlerType:[self eventHandlerType]
                  forView:[self findViewForEvents]];
}

- (void)sendTouchEventInState:(RNGestureHandlerState)state forViewWithTag:(NSNumber *)reactTag
{
  if ([self usesNativeOrVirtualDetector]) {
    [self.emitter sendNativeTouchEventForGestureHandler:self
                                        withPointerType:_pointerType
                                         forHandlerType:[self eventHandlerType]];
  } else {
    id extraData = [RNGestureHandlerEventExtraData forEventType:_pointerTracker.eventType
                                            withChangedPointers:_pointerTracker.changedPointersData
                                                withAllPointers:_pointerTracker.allPointersData
                                            withNumberOfTouches:_pointerTracker.trackedPointersCount
                                                withPointerType:_pointerType];
    id event = [[RNGestureHandlerEvent alloc] initWithReactTag:reactTag
                                                    handlerTag:_tag
                                                         state:state
                                                     extraData:extraData
                                                forHandlerType:[self eventHandlerType]
                                                 coalescingKey:[_tag intValue]];

    [self.emitter sendEvent:event
             withActionType:self.actionType
             forHandlerType:[self eventHandlerType]
                    forView:self.recognizer.view];
  }
}

- (RNGestureHandlerState)recognizerState
{
  switch (_recognizer.state) {
    case UIGestureRecognizerStateBegan:
    case UIGestureRecognizerStatePossible:
      return RNGestureHandlerStateBegan;
    case UIGestureRecognizerStateEnded:
      return RNGestureHandlerStateEnd;
    case UIGestureRecognizerStateFailed:
      return RNGestureHandlerStateFailed;
    case UIGestureRecognizerStateCancelled:
      return RNGestureHandlerStateCancelled;
    case UIGestureRecognizerStateChanged:
      return RNGestureHandlerStateActive;
  }
  return RNGestureHandlerStateUndetermined;
}

- (RNGestureHandlerState)state
{
  // instead of mapping state of the recognizer directly, use value mapped when handleGesture was
  // called, making it correct while awaiting for another handler failure
  return _state;
}

#pragma mark Manual activation

- (void)stopActivationBlocker
{
  if (_manualActivationRecognizer != nil) {
    [_manualActivationRecognizer fail];
  }
}

- (void)setManualActivation:(BOOL)manualActivation
{
  _manualActivation = manualActivation;
  [self syncManualActivationRecognizer];
}

- (void)syncManualActivationRecognizer
{
  BOOL hasRecognizer = _manualActivationRecognizer != nil;

  if (hasRecognizer == _manualActivation) {
    return;
  }

  if (_manualActivation) {
    _manualActivationRecognizer = [[RNManualActivationRecognizer alloc] initWithGestureHandler:self];

    if (_recognizer.view != nil) {
      [_recognizer.view addGestureRecognizer:_manualActivationRecognizer];
    }
  } else {
    [_manualActivationRecognizer.view removeGestureRecognizer:_manualActivationRecognizer];
    _manualActivationRecognizer = nil;
  }
}

- (void)bindManualActivationToView:(RNGHUIView *)view
{
  if (_manualActivationRecognizer != nil) {
    [view addGestureRecognizer:_manualActivationRecognizer];
  }
}

- (void)unbindManualActivation
{
  if (_manualActivationRecognizer != nil) {
    [_manualActivationRecognizer.view removeGestureRecognizer:_manualActivationRecognizer];
  }
}

#pragma mark UIGestureRecognizerDelegate

+ (RNGestureHandler *)findGestureHandlerByRecognizer:(UIGestureRecognizer *)recognizer
{
  RNGestureHandler *handler = recognizer.gestureHandler;
  if (handler != nil) {
    return handler;
  }

  // We may try to extract "DummyGestureHandler" in case when "otherGestureRecognizer" belongs to
  // a native view being wrapped with "NativeViewGestureHandler"
  RNGHUIView *view = recognizer.view;
  while (view != nil) {
    for (UIGestureRecognizer *candidateRecognizer in view.gestureRecognizers) {
      if ([candidateRecognizer isKindOfClass:[RNDummyGestureRecognizer class]]) {
        return candidateRecognizer.gestureHandler;
      }
    }

    if ([view isKindOfClass:[RCTViewComponentView class]]) {
      return nil;
    }

    view = view.superview;
  }

  return nil;
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
    shouldBeRequiredToFailByGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer
{
  RNGestureHandler *handler = [RNGestureHandler findGestureHandlerByRecognizer:otherGestureRecognizer];
  if ([handler isKindOfClass:[RNNativeViewGestureHandler class]]) {
    for (NSNumber *handlerTag in handler->_handlersToWaitFor) {
      if ([_tag isEqual:handlerTag]) {
        return YES;
      }
    }
  }

  if (handler != nil) {
    for (NSNumber *handlerTag in _handlersThatShouldWait) {
      if ([handler.tag isEqual:handlerTag]) {
        return YES;
      }
    }
  }

  return NO;
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
    shouldRequireFailureOfGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer
{
  RNGestureHandler *handler = [RNGestureHandler findGestureHandlerByRecognizer:otherGestureRecognizer];
  if (handler == nil) {
    return NO;
  }

  for (NSNumber *handlerTag in _handlersToWaitFor) {
    if ([handler.tag isEqual:handlerTag]) {
      return YES;
    }
  }

  for (NSNumber *handlerTag in handler->_handlersThatShouldWait) {
    if ([_tag isEqual:handlerTag]) {
      return YES;
    }
  }

  return NO;
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
    shouldRecognizeSimultaneouslyWithGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer
{
  if (_recognizer.state == UIGestureRecognizerStateBegan && _recognizer.state == UIGestureRecognizerStatePossible) {
    return YES;
  }

  if ([self areScrollViewRecognizersCompatible:gestureRecognizer otherRecognizer:otherGestureRecognizer]) {
    return YES;
  }

  RNGestureHandler *handler = [RNGestureHandler findGestureHandlerByRecognizer:otherGestureRecognizer];
  if (handler != nil) {
    if ([_simultaneousHandlers count]) {
      for (NSNumber *handlerTag in _simultaneousHandlers) {
        if ([handler.tag isEqual:handlerTag]) {
          return YES;
        }
      }
    }

    if (handler->_simultaneousHandlers) {
      for (NSNumber *handlerTag in handler->_simultaneousHandlers) {
        if ([self.tag isEqual:handlerTag]) {
          return YES;
        }
      }
    }
  }
  return NO;
}

- (BOOL)areScrollViewRecognizersCompatible:(UIGestureRecognizer *)gestureRecognizer
                           otherRecognizer:(UIGestureRecognizer *)otherGestureRecognizer
{
  if ([self isUIScrollViewPanGestureRecognizer:otherGestureRecognizer] &&
      [gestureRecognizer isKindOfClass:[RNDummyGestureRecognizer class]]) {
    RNGHUIScrollView *scrollView = [self retrieveScrollView:gestureRecognizer.view];
    if (scrollView && scrollView == otherGestureRecognizer.view) {
      return YES;
    }
  }

  return NO;
}

#if !TARGET_OS_OSX
// is UIPanGestureRecognizer and has scrollView property
- (BOOL)isUIScrollViewPanGestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
{
  return [gestureRecognizer isKindOfClass:[UIPanGestureRecognizer class]] &&
      [gestureRecognizer respondsToSelector:@selector(scrollView)];
}

#else

- (BOOL)isUIScrollViewPanGestureRecognizer:(NSGestureRecognizer *)gestureRecognizer
{
  return NO;
}

#endif

- (RNGHUIScrollView *)retrieveScrollView:(RNGHUIView *)view
{
  if ([view isKindOfClass:[RCTEnhancedScrollView class]]) {
    return (RCTEnhancedScrollView *)view;
  }

  if ([view isKindOfClass:[RCTScrollViewComponentView class]]) {
    RNGHUIScrollView *scrollView = ((RCTScrollViewComponentView *)view).scrollView;
    return scrollView;
  }

  return nil;
}

- (void)reset
{
  // do not reset states while gesture is tracking pointers, as gestureRecognizerShouldBegin
  // might be called after some pointers are down, and after state manipulation by the user.
  // Pointer tracker calls this method when it resets, and in that case it no longer tracks
  // any pointers, thus entering this if
  //
  // Also do not clear _lastState while the gesture is in flight (BEGAN/ACTIVE) - the final
  // state-change event hasn't been dispatched yet. When the view is removed mid-gesture,
  // the pointer tracker resets before the recognizer's cancel action fires; clearing _lastState
  // here would corrupt the prevState of the outgoing CANCELLED event and break the onActivate/onDeactivate guarantee.
  if ((!_needsPointerData || _pointerTracker.trackedPointersCount == 0) && _lastState != RNGestureHandlerStateBegan &&
      _lastState != RNGestureHandlerStateActive) {
    _lastState = RNGestureHandlerStateUndetermined;
    _state = RNGestureHandlerStateBegan;
  }
}

// The virtual detector has a virtual view tag set only if the real hierarchy was folded
// into a single View — only then is hit-testing routed through the virtual view.
- (BOOL)hasVirtualTarget
{
  return _actionType == RNGestureHandlerActionTypeVirtualDetector && _virtualViewTag != nil;
}

- (BOOL)virtualTargetContainsPoint:(CGPoint)point
{
  return [self isVirtualViewTag:_virtualViewTag touchedAtPoint:point inView:_recognizer.view];
}

- (BOOL)containsPointInView
{
  if ([self hasVirtualTarget]) {
    return [self virtualTargetContainsPoint:[_recognizer locationInView:_recognizer.view]];
  }

  RNGHUIView *viewToHitTest = _recognizer.view;

  if (_shouldCancelWhenOutside && [self usesNativeOrVirtualDetector] && [_recognizer.view.subviews count] > 0) {
    viewToHitTest = _recognizer.view.subviews[0];
  }

  CGPoint location = [_recognizer locationInView:viewToHitTest];
  CGRect hitFrame = RNGHHitSlopInsetRect(viewToHitTest.bounds, _hitSlop);

  return CGRectContainsPoint(hitFrame, location);
}

- (BOOL)wantsToHandleEventsAtPoint:(CGPoint)point
{
  if ([self hasVirtualTarget]) {
    // point is in _recognizer.view (detector) coordinate space; search the whole subtree
    return [self virtualTargetContainsPoint:point];
  }

  RNGHUIView *viewToHitTest = _recognizer.view;

  if ([self usesNativeOrVirtualDetector] && [_recognizer.view.subviews count] > 0 &&
      _recognizer.view == self.hostDetectorView) {
    viewToHitTest = _recognizer.view.subviews[0];
    point = [_recognizer.view convertPoint:point toView:viewToHitTest];
  }

  CGRect hitFrame = RNGHHitSlopInsetRect(viewToHitTest.bounds, _hitSlop);
  return CGRectContainsPoint(hitFrame, point);
}

- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)gestureRecognizer
{
  if ([_handlersToWaitFor count]) {
    for (RNGestureHandler *handler in [allGestureHandlers allObjects]) {
      if (handler != nil &&
          (handler.state == RNGestureHandlerStateActive ||
           handler->_recognizer.state == UIGestureRecognizerStateBegan)) {
        for (NSNumber *handlerTag in _handlersToWaitFor) {
          if ([handler.tag isEqual:handlerTag]) {
            return NO;
          }
        }
      }
    }
  }

#if TARGET_OS_OSX
  // On iOS this gate lives in gestureRecognizer:shouldReceiveTouch: instead — this delegate method is
  // also invoked manually by some recognizers (Pan) before any touch is tracked, when locationInView
  // returns a stale point, and at the Began transition the pointer may have legitimately left the
  // virtual view already. AppKit has no shouldReceiveTouch equivalent, so macOS keeps the check here.
  if ([self hasVirtualTarget] && ![self virtualTargetContainsPoint:[_recognizer locationInView:_recognizer.view]]) {
    return NO;
  }
#endif

  [self reset];
  return YES;
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldReceiveTouch:(RNGHUITouch *)touch
{
#if !TARGET_OS_OSX
  // Virtual-detector handlers only handle touches that start on their virtual view. This is the
  // earliest point where the touch's own location is available (the recognizer hasn't received it
  // yet, so recognizer.locationInView is not usable), matching how Android routes by the initial
  // touch position at down time.
  if ([self hasVirtualTarget] && ![self virtualTargetContainsPoint:[touch locationInView:gestureRecognizer.view]]) {
    return NO;
  }
#endif

  // If hitSlop is set we use it to determine if a given gesture recognizer should start processing
  // touch stream. This only works for negative values of hitSlop as this method won't be triggered
  // unless touch startes in the bounds of the attached view. To acheve similar effect with positive
  // values of hitSlop one should set hitSlop for the underlying view. This limitation is due to the
  // fact that hitTest method is only available at the level of UIView
  if (RNGH_HIT_SLOP_IS_SET(_hitSlop)) {
#if TARGET_OS_OSX
    CGPoint location = [gestureRecognizer.view convertPoint:touch.locationInWindow fromView:nil];
#else
    CGPoint location = [touch locationInView:gestureRecognizer.view];
#endif
    CGRect hitFrame = RNGHHitSlopInsetRect(gestureRecognizer.view.bounds, _hitSlop);
    return CGRectContainsPoint(hitFrame, location);
  }
  return YES;
}

- (BOOL)wantsToAttachDirectlyToView
{
  return NO;
}

- (BOOL)isContinuous
{
  return NO;
}

@end
