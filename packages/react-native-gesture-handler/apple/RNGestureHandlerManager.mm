#import "RNGestureHandlerManager.h"

#import <React/RCTComponent.h>
#import <React/RCTEventDispatcherProtocol.h>
#import <React/RCTLog.h>
#import <React/RCTModalHostViewController.h>
#import <React/RCTRootView.h>
#import <React/RCTUIManager.h>
#import <React/RCTViewManager.h>

#import "RNGestureHandler.h"
#import "RNGestureHandlerActionType.h"
#import "RNGestureHandlerEventHandlerType.h"
#import "RNGestureHandlerNativeEventUtils.h"
#import "RNGestureHandlerState.h"
#import "RNRootViewGestureRecognizer.h"

#import <React/RCTFabricModalHostViewController.h>
#import <React/RCTSurfaceTouchHandler.h>
#import <React/RCTSurfaceView.h>
#import <React/RCTViewComponentView.h>

#import "Handlers/RNFlingHandler.h"
#import "Handlers/RNForceTouchHandler.h"
#import "Handlers/RNHoverHandler.h"
#import "Handlers/RNLongPressHandler.h"
#import "Handlers/RNManualHandler.h"
#import "Handlers/RNNativeViewHandler.h"
#import "Handlers/RNPanHandler.h"
#import "Handlers/RNPinchHandler.h"
#import "Handlers/RNRotationHandler.h"
#import "Handlers/RNTapHandler.h"

// We use the method below instead of RCTLog because we log out messages after the bridge gets
// turned down in some cases. Which normally with RCTLog would cause a crash in DEBUG mode
#define RCTLifecycleLog(...) \
  RCTDefaultLogFunction(     \
      RCTLogLevelInfo, RCTLogSourceNative, @(__FILE__), @(__LINE__), [NSString stringWithFormat:__VA_ARGS__])

constexpr int NEW_ARCH_NUMBER_OF_ATTACH_RETRIES = 25;

@interface RNGestureHandlerManager () <RNGestureHandlerEventEmitter, RNRootViewGestureRecognizerDelegate>

@end

@implementation RNGestureHandlerManager {
  RNGestureHandlerRegistry *_registry;
  NSHashTable<RNRootViewGestureRecognizer *> *_rootViewGestureRecognizers;
  NSMutableDictionary<NSNumber *, NSNumber *> *_attachRetryCounter;
  NSMutableSet *_droppedHandlers;
  NSMutableDictionary<NSNumber *, NSNumber *> *_viewTagsOfBoundHandlers;
  RCTModuleRegistry *_moduleRegistry;
  RCTViewRegistry *_viewRegistry;
  id<RCTEventDispatcherProtocol> _eventDispatcher;
  id _reanimatedModule;
}

- (RNGestureHandlerRegistry *)registry
{
  return _registry;
}

- (instancetype)initWithModuleRegistry:(RCTModuleRegistry *)moduleRegistry viewRegistry:(RCTViewRegistry *)viewRegistry
{
  if ((self = [super init])) {
    _moduleRegistry = moduleRegistry;
    _viewRegistry = viewRegistry;
    _eventDispatcher = [_moduleRegistry moduleForName:"EventDispatcher"];
    [self initCommonProps];
  }
  return self;
}

- (void)initCommonProps
{
  _registry = [RNGestureHandlerRegistry new];
  _rootViewGestureRecognizers = [NSHashTable hashTableWithOptions:NSPointerFunctionsWeakMemory];
  _attachRetryCounter = [[NSMutableDictionary alloc] init];
  _droppedHandlers = [NSMutableSet set];
  _viewTagsOfBoundHandlers = [NSMutableDictionary new];
}

- (void)createGestureHandler:(NSString *)handlerName tag:(NSNumber *)handlerTag config:(NSDictionary *)config
{
  if ([_registry handlerWithTag:handlerTag] != nullptr) {
    NSString *errorMessage = [NSString
        stringWithFormat:
            @"Handler with tag %@ already exists. Please ensure that no Gesture instance is used across multiple GestureDetectors.",
            handlerTag];
    @throw [NSException exceptionWithName:@"HandlerAlreadyRegistered" reason:errorMessage userInfo:nil];
  }

  static NSDictionary *map;
  static dispatch_once_t mapToken;
  dispatch_once(&mapToken, ^{
    map = @{
      @"PanGestureHandler" : [RNPanGestureHandler class],
      @"TapGestureHandler" : [RNTapGestureHandler class],
      @"FlingGestureHandler" : [RNFlingGestureHandler class],
      @"LongPressGestureHandler" : [RNLongPressGestureHandler class],
      @"NativeViewGestureHandler" : [RNNativeViewGestureHandler class],
      @"PinchGestureHandler" : [RNPinchGestureHandler class],
      @"RotationGestureHandler" : [RNRotationGestureHandler class],
      @"ForceTouchGestureHandler" : [RNForceTouchHandler class],
      @"ManualGestureHandler" : [RNManualGestureHandler class],
      @"HoverGestureHandler" : [RNHoverGestureHandler class],
    };
  });

  Class nodeClass = map[handlerName];
  if (!nodeClass) {
    RCTLogError(@"Gesture handler type %@ is not supported", handlerName);
    return;
  }

  RNGestureHandler *gestureHandler = [[nodeClass alloc] initWithTag:handlerTag];
  [gestureHandler setConfig:config];
  [_registry registerGestureHandler:gestureHandler];

  __weak id<RNGestureHandlerEventEmitter> emitter = self;
  gestureHandler.emitter = emitter;
}

- (void)attachGestureHandler:(nonnull NSNumber *)handlerTag
               toViewWithTag:(nonnull NSNumber *)viewTag
              withActionType:(RNGestureHandlerActionType)actionType
{
  [self attachGestureHandler:handlerTag toViewWithTag:viewTag withActionType:actionType withHostDetector:nil];
}

- (void)attachGestureHandler:(nonnull NSNumber *)handlerTag
               toViewWithTag:(nonnull NSNumber *)viewTag
              withActionType:(RNGestureHandlerActionType)actionType
            withHostDetector:(nullable RNGHUIView *)hostDetector
{
  RNGHUIView *view = [_viewRegistry viewForReactTag:viewTag];

  if (view == nil || view.superview == nil) {
    // There are a few reasons we could end up here:
    // - the native view corresponding to the viewtag hasn't yet been created
    // - the native view has been created, but it's not attached to window
    // - the native view will not exist because it got flattened
    // In the first two cases we just want to wait until the view gets created or gets attached to its superview
    // In the third case we don't want to do anything but we cannot easily distinguish it here, hece the abomination
    // below
    // TODO: would be great to have a better solution, although it might require migration to the shadow nodes from
    // viewTags

    NSNumber *counter = [_attachRetryCounter objectForKey:viewTag];
    if (counter == nil) {
      counter = @1;
    } else {
      counter = [NSNumber numberWithInt:counter.intValue + 1];
    }

    if (counter.intValue > NEW_ARCH_NUMBER_OF_ATTACH_RETRIES) {
      [_attachRetryCounter removeObjectForKey:viewTag];
    } else {
      [_attachRetryCounter setObject:counter forKey:viewTag];

      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 0.1 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (![_droppedHandlers containsObject:handlerTag]) {
          [self attachGestureHandler:handlerTag
                       toViewWithTag:viewTag
                      withActionType:actionType
                    withHostDetector:hostDetector];
        }
      });
    }

    return;
  }

  [_attachRetryCounter removeObjectForKey:viewTag];
  [self maybeBindHandler:handlerTag toViewWithTag:viewTag withActionType:actionType withHostDetector:hostDetector];
}

// Resolves a view tag to its native UIView (including contentView unwrapping),
// sets reactTag, and binds the gesture handler to it. No-op if the handler is
// already attached to the correct view.
- (void)maybeBindHandler:(nonnull NSNumber *)handlerTag
           toViewWithTag:(nonnull NSNumber *)viewTag
          withActionType:(RNGestureHandlerActionType)actionType
        withHostDetector:(nullable RNGHUIView *)hostDetector
{
  RNGHUIView *view = [_viewRegistry viewForReactTag:viewTag];
  if (view == nil || view.superview == nil) {
    return;
  }
  RNGHUIView *taggedView = view;

  // I think it should be moved to RNNativeViewHandler, but that would require
  // additional logic for setting contentView.reactTag, this works for now
  if ([view isKindOfClass:[RCTViewComponentView class]]) {
    RCTViewComponentView *componentView = (RCTViewComponentView *)view;
    if (componentView.contentView != nil) {
      view = componentView.contentView;
    }
  }

  RNGestureHandler *handler = [_registry handlerWithTag:handlerTag];

  // Already attached to the correct native view, nothing to do.
  if (handler != nil && handler.recognizer.view == view && handler.actionType == actionType) {
    return;
  }

  view.reactTag = viewTag; // necessary for RNReanimated eventHash (e.g. "42onGestureHandlerEvent"), also will be
                           // returned as event.target

  [_registry attachHandlerWithTag:handlerTag toView:view withActionType:actionType withHostDetector:hostDetector];
  handler.taggedView = taggedView;
  _viewTagsOfBoundHandlers[handlerTag] = viewTag;
  [self registerViewWithGestureRecognizerAttachedIfNeeded:view];
}

- (void)attachHandlerForDetectorWithTag:(nonnull NSNumber *)handlerTag
                                 toView:(nonnull RNGHUIView *)view
                         withActionType:(RNGestureHandlerActionType)actionType
                       withHostDetector:(nullable RNGHUIView *)hostDetector
{
  [_registry attachHandlerWithTag:handlerTag toView:view withActionType:actionType withHostDetector:hostDetector];
  [_viewTagsOfBoundHandlers removeObjectForKey:handlerTag];
  [self registerViewWithGestureRecognizerAttachedIfNeeded:view];
}

- (void)setGestureHandlerConfig:(NSNumber *)handlerTag config:(NSDictionary *)config
{
  RNGestureHandler *handler = [_registry handlerWithTag:handlerTag];
  [handler setConfig:config];
}

- (void)updateGestureHandlerConfig:(NSNumber *)handlerTag config:(NSDictionary *)config
{
  RNGestureHandler *handler = [_registry handlerWithTag:handlerTag];
  [handler updateConfig:config];
}

- (void)updateGestureHandlerRelations:(NSNumber *)handlerTag relations:(NSDictionary *)relations
{
  RNGestureHandler *handler = [_registry handlerWithTag:handlerTag];
  [handler updateRelations:relations];
}

- (void)dropGestureHandler:(NSNumber *)handlerTag
{
  [_registry dropHandlerWithTag:handlerTag];
  [_droppedHandlers addObject:handlerTag];
  [_viewTagsOfBoundHandlers removeObjectForKey:handlerTag];
}

- (void)dropAllGestureHandlers
{
  [_registry dropAllHandlers];
  [_viewTagsOfBoundHandlers removeAllObjects];
}

- (id)handlerWithTag:(NSNumber *)handlerTag
{
  return [_registry handlerWithTag:handlerTag];
}

- (void)reattachHandlersIfNeeded
{
  // Handlers using the old api or virtual detectors are bound to views by tag. On Fabric, the view
  // of an unmounted component (e.g. under display:none) goes to the recycle pool and may be reused
  // by another component, so detach from it and bind again once a view for the tag is mounted.
  for (NSNumber *handlerTag in _viewTagsOfBoundHandlers.allKeys) {
    NSNumber *viewTag = _viewTagsOfBoundHandlers[handlerTag];
    RNGestureHandler *handler = [_registry handlerWithTag:handlerTag];
    if (handler == nil) {
      // The handler has been dropped. Its final event, sent while it detaches from the view, can
      // run a mount synchronously (e.g. Reanimated layout animations) before the tag is removed.
      [_viewTagsOfBoundHandlers removeObjectForKey:handlerTag];
      continue;
    }
    RNGHUIView *hostDetector = handler.hostDetectorView;
    if ([handler usesNativeOrVirtualDetector] && hostDetector == nil) {
      // The detector has detached the handler.
      [_viewTagsOfBoundHandlers removeObjectForKey:handlerTag];
      continue;
    }

    if ([_viewRegistry viewForReactTag:viewTag] == handler.taggedView) {
      continue;
    }

    // Some handlers (e.g. hover on macOS) don't call super in unbindFromView.
    [handler unbindFromView];
    handler.taggedView = nil;
    // Keep the detector, so it can still detach the handler while it has no view.
    handler.hostDetectorView = hostDetector;
    [self maybeBindHandler:handlerTag
             toViewWithTag:viewTag
            withActionType:handler.actionType
          withHostDetector:hostDetector];
  }
}

#pragma mark Root Views Management

#if !TARGET_OS_OSX
static BOOL RNGHIsScreensTouchHandlerHost(RNGHUIView *view)
{
  static Class fullWindowOverlayContainerClass;
  static Class screenViewClass;
  static SEL isModalSelector;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    fullWindowOverlayContainerClass = NSClassFromString(@"RNSFullWindowOverlayContainer");
    screenViewClass = NSClassFromString(@"RNSScreenView");
    isModalSelector = NSSelectorFromString(@"isModal");
  });

  if (fullWindowOverlayContainerClass != nil && [view isKindOfClass:fullWindowOverlayContainerClass]) {
    return YES;
  }

  if (screenViewClass != nil && [view isKindOfClass:screenViewClass]) {
    // For now we consider only modals
    return [view respondsToSelector:isModalSelector] && [[view valueForKey:@"isModal"] boolValue];
  }

  return NO;
}
#endif // !TARGET_OS_OSX

- (void)registerViewWithGestureRecognizerAttachedIfNeeded:(RNGHUIView *)childView
{
  [self registerViewWithGestureRecognizerAttachedIfNeeded:childView isRetry:NO];
}

- (void)registerViewWithGestureRecognizerAttachedIfNeeded:(RNGHUIView *)childView isRetry:(BOOL)isRetry
{
  RNGHUIView *touchHandlerView = childView;

#if !TARGET_OS_OSX
  if ([[childView reactViewController] isKindOfClass:[RCTFabricModalHostViewController class]]) {
    touchHandlerView = [childView reactViewController].view;
  } else {
    while (touchHandlerView != nil && ![touchHandlerView isKindOfClass:[RCTSurfaceView class]] &&
           !RNGHIsScreensTouchHandlerHost(touchHandlerView)) {
      touchHandlerView = touchHandlerView.superview;
    }
  }
#else
  while (touchHandlerView != nil && ![touchHandlerView isKindOfClass:[RCTSurfaceView class]]) {
    touchHandlerView = touchHandlerView.superview;
  }
#endif // !TARGET_OS_OSX

  if (touchHandlerView == nil) {
#if !TARGET_OS_OSX
    // Handlers are attached while the mounting transaction is still in progress — the view's
    // ancestor chain may not be assembled yet (Fabric connects subtrees children-first), in
    // which case the walk above dead-ends before reaching any touch-handling root. Retry once
    // on the next run loop turn, when mounting has finished and the hierarchy is connected.
    if (!isRetry) {
      dispatch_async(dispatch_get_main_queue(), ^{
        [self registerViewWithGestureRecognizerAttachedIfNeeded:childView isRetry:YES];
      });
    }
#endif
    return;
  }

  // Many views can return the same touchHandler so we check if the one we want to register
  // is not already present in the set.
  for (UIGestureRecognizer *recognizer in touchHandlerView.gestureRecognizers) {
    if ([recognizer isKindOfClass:[RNRootViewGestureRecognizer class]]) {
      return;
    }
  }

  RCTLifecycleLog(@"[GESTURE HANDLER] Initialize gesture handler for view %@", touchHandlerView);
  RNRootViewGestureRecognizer *recognizer = [RNRootViewGestureRecognizer new];
  recognizer.delegate = self;
#if !TARGET_OS_OSX
  touchHandlerView.userInteractionEnabled = YES;
#endif
  [touchHandlerView addGestureRecognizer:recognizer];
  [_rootViewGestureRecognizers addObject:recognizer];
}

- (void)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
    didActivateInViewWithTouchHandler:(RNGHUIView *)viewWithTouchHandler
{
  // Cancel touches in RN's root view in order to cancel all in-js recognizers

  // As scroll events are special-cased in RN responder implementation and sending them would
  // trigger JS responder change, we don't cancel touches if the handler that got activated is
  // a scroll recognizer. This way root view will keep sending touchMove and touchEnd events
  // and therefore allow JS responder to properly release the responder at the end of the touch
  // stream.
  // NOTE: this is not a proper fix and solving this problem requires upstream fixes to RN. In
  // particular if we have one PanHandler and ScrollView that can work simultaniously then when
  // the Pan handler activates it would still tigger cancel events.
  // Once the upstream fix lands the line below along with this comment can be removed
  if ([gestureRecognizer.view isKindOfClass:[RNGHScrollView class]]) {
    return;
  }

  UIGestureRecognizer *touchHandler = nil;

  // this way we can extract the touch handler on both architectures relatively easily
  for (UIGestureRecognizer *recognizer in [viewWithTouchHandler gestureRecognizers]) {
    if ([recognizer isKindOfClass:[RCTSurfaceTouchHandler class]]) {
      touchHandler = recognizer;
      break;
    }
  }

#if !TARGET_OS_OSX
  if (touchHandler == nil && [viewWithTouchHandler respondsToSelector:NSSelectorFromString(@"touchHandler")]) {
    // An RNSScreenView may not have the touch handler attached directly (e.g. touches on it are
    // still driven by an ancestor's touch handler) — ask react-native-screens for the one
    // responsible for this screen.
    id screenTouchHandler = [viewWithTouchHandler valueForKey:@"touchHandler"];
    if ([screenTouchHandler isKindOfClass:[RCTSurfaceTouchHandler class]]) {
      touchHandler = screenTouchHandler;
    }
  }
#endif // !TARGET_OS_OSX

  [touchHandler setEnabled:NO];
  [touchHandler setEnabled:YES];
}

#pragma mark Events

- (void)sendEvent:(RNGestureHandlerStateChange *)event
    withActionType:(RNGestureHandlerActionType)actionType
    forHandlerType:(RNGestureHandlerEventHandlerType)eventHandlerType
           forView:(RNGHUIView *)detectorView // Typing as RNGestureHandlerDetector is preferable
                                              // but results in a compilation error.
{
  switch (actionType) {
    case RNGestureHandlerActionTypeVirtualDetector:
    case RNGestureHandlerActionTypeNativeDetector: {
      [self sendNativeOrVirtualEvent:event
                      withActionType:actionType
                      forHandlerType:eventHandlerType
                             forView:detectorView];
      break;
    }

    case RNGestureHandlerActionTypeReanimatedWorklet:
      [self sendEventForReanimated:event];
      break;

    case RNGestureHandlerActionTypeNativeAnimatedEvent:
      if ([event.eventName isEqualToString:@"onGestureHandlerEvent"]) {
        [self sendEventForNativeAnimatedEvent:event];
      } else {
        // Although onGestureEvent prop is an Animated.event with useNativeDriver: true,
        // onHandlerStateChange prop is still a regular JS function.
        // Also, Animated.event is only supported with old API.
        [self sendEventForJSFunctionOldAPI:event];
      }
      break;

    case RNGestureHandlerActionTypeJSFunctionOldAPI:
      [self sendEventForJSFunctionOldAPI:event];
      break;

    case RNGestureHandlerActionTypeJSFunctionNewAPI:
      [self sendEventForJSFunctionNewAPI:event];
      break;

    case RNGestureHandlerActionTypeNone:
      // Consumed on the native side (e.g. by the button), no events are sent to JS.
      break;
  }
}

- (void)sendNativeTouchEventForGestureHandler:(RNGestureHandler *)handler
                              withPointerType:(NSInteger)pointerType
                               forHandlerType:(RNGestureHandlerEventHandlerType)eventHandlerType
{
  RNGestureHandlerDetector *detector = (RNGestureHandlerDetector *)[handler findViewForEvents];

  // We have to double the logic since event types come from codegen.
  if (eventHandlerType == RNGestureHandlerEventHandlerTypeReanimated) {
    facebook::react::RNGestureHandlerDetectorEventEmitter::OnGestureHandlerReanimatedTouchEvent nativeEvent = {
        .handlerTag = [handler.tag intValue],
        .state = static_cast<int>(handler.state),
        .pointerType = static_cast<int>(pointerType),
        .numberOfTouches = handler.pointerTracker.trackedPointersCount,
        .eventType = static_cast<int>(handler.pointerTracker.eventType),
        .changedTouches = {},
        .allTouches = {},
    };

    for (NSDictionary<NSString *, NSNumber *> *touch in handler.pointerTracker.allPointersData) {
      nativeEvent.allTouches.push_back({
          .id = [[touch valueForKey:@"id"] intValue],
          .x = [[touch valueForKey:@"x"] doubleValue],
          .y = [[touch valueForKey:@"y"] doubleValue],
          .absoluteX = [[touch valueForKey:@"absoluteX"] doubleValue],
          .absoluteY = [[touch valueForKey:@"absoluteY"] doubleValue],
      });
    }

    for (NSDictionary<NSString *, NSNumber *> *touch in handler.pointerTracker.changedPointersData) {
      nativeEvent.changedTouches.push_back({
          .id = [[touch valueForKey:@"id"] intValue],
          .x = [[touch valueForKey:@"x"] doubleValue],
          .y = [[touch valueForKey:@"y"] doubleValue],
          .absoluteX = [[touch valueForKey:@"absoluteX"] doubleValue],
          .absoluteY = [[touch valueForKey:@"absoluteY"] doubleValue],
      });
    }

    [detector dispatchReanimatedTouchEvent:nativeEvent];
  } else {
    facebook::react::RNGestureHandlerDetectorEventEmitter::OnGestureHandlerTouchEvent nativeEvent = {
        .handlerTag = [handler.tag intValue],
        .state = static_cast<int>(handler.state),
        .pointerType = static_cast<int>(pointerType),
        .numberOfTouches = handler.pointerTracker.trackedPointersCount,
        .eventType = static_cast<int>(handler.pointerTracker.eventType),
        .changedTouches = {},
        .allTouches = {},
    };

    for (NSDictionary<NSString *, NSNumber *> *touch in handler.pointerTracker.allPointersData) {
      nativeEvent.allTouches.push_back({
          .id = [[touch valueForKey:@"id"] intValue],
          .x = [[touch valueForKey:@"x"] doubleValue],
          .y = [[touch valueForKey:@"y"] doubleValue],
          .absoluteX = [[touch valueForKey:@"absoluteX"] doubleValue],
          .absoluteY = [[touch valueForKey:@"absoluteY"] doubleValue],
      });
    }

    for (NSDictionary<NSString *, NSNumber *> *touch in handler.pointerTracker.changedPointersData) {
      nativeEvent.changedTouches.push_back({
          .id = [[touch valueForKey:@"id"] intValue],
          .x = [[touch valueForKey:@"x"] doubleValue],
          .y = [[touch valueForKey:@"y"] doubleValue],
          .absoluteX = [[touch valueForKey:@"absoluteX"] doubleValue],
          .absoluteY = [[touch valueForKey:@"absoluteY"] doubleValue],
      });
    }

    [detector dispatchTouchEvent:nativeEvent];
  }
}

- (void)sendEventForReanimated:(RNGestureHandlerStateChange *)event
{
  // Delivers the event to Reanimated.
  if (_reanimatedModule == nil) {
    _reanimatedModule = [_moduleRegistry moduleForName:"ReanimatedModule"];
  }

  [_reanimatedModule eventDispatcherWillDispatchEvent:event];
}

- (void)sendEventForNativeAnimatedEvent:(RNGestureHandlerStateChange *)event
{
  // Delivers the event to NativeAnimated[Turbo]Module via the dispatcher's
  // observer mechanism. We don't go through sendEvent: because that also
  // dispatches the event to JS via RCTEventEmitter.receiveEvent, which is no
  // longer a registered callable module in RN 0.86+ (Fabric-only).
  [_eventDispatcher notifyObserversOfEvent:event];
}

- (void)sendEventForJSFunctionOldAPI:(RNGestureHandlerStateChange *)event
{
  // Delivers the event to JS (old RNGH API).
  [self sendEventForDeviceEvent:event];
}

- (void)sendEventForJSFunctionNewAPI:(RNGestureHandlerStateChange *)event
{
  // Delivers the event to JS (new RNGH API).
  [self sendEventForDeviceEvent:event];
}

- (void)sendEventForDeviceEvent:(RNGestureHandlerStateChange *)event
{
  // Delivers the event to JS as a device event.
  NSMutableDictionary *body = [[event arguments] objectAtIndex:2];
  [_eventDispatcher sendDeviceEventWithName:@"onGestureHandlerStateChange" body:body];
}

- (void)sendNativeOrVirtualEvent:(RNGestureHandlerStateChange *)event
                  withActionType:(RNGestureHandlerActionType)actionType
                  forHandlerType:(RNGestureHandlerEventHandlerType)eventHandlerType
                         forView:(RNGHUIView *)detectorView
{
  if ([event isKindOfClass:[RNGestureHandlerEvent class]]) {
    RNGestureHandlerEvent *gestureEvent = (RNGestureHandlerEvent *)event;

    switch (eventHandlerType) {
      case RNGestureHandlerEventHandlerTypeAnimated: {
        [self sendEventForNativeAnimatedEvent:event];
        auto nativeEvent = [gestureEvent getNativeEvent];
        [(RNGestureHandlerDetector *)detectorView dispatchAnimatedGestureEvent:nativeEvent];
        break;
      }
      case RNGestureHandlerEventHandlerTypeReanimated: {
        auto nativeEvent = [gestureEvent getReanimatedNativeEvent];
        [(RNGestureHandlerDetector *)detectorView dispatchReanimatedGestureEvent:nativeEvent];
        break;
      }
      case RNGestureHandlerEventHandlerTypeJS: {
        auto nativeEvent = [gestureEvent getNativeEvent];
        [(RNGestureHandlerDetector *)detectorView dispatchGestureEvent:nativeEvent];
        break;
      }
    }
  } else {
    if (eventHandlerType == RNGestureHandlerEventHandlerTypeReanimated) {
      auto nativeEvent = [event getReanimatedNativeEvent];
      [(RNGestureHandlerDetector *)detectorView dispatchReanimatedStateChangeEvent:nativeEvent];
    } else {
      auto nativeEvent = [event getNativeEvent];
      [(RNGestureHandlerDetector *)detectorView dispatchStateChangeEvent:nativeEvent];
    }
  }
}

- (RNGHUIView *)viewForReactTag:(NSNumber *)reactTag
{
  return [_viewRegistry viewForReactTag:reactTag];
}
@end
