#import "RNGestureHandlerModule.h"

#import <React/RCTComponent.h>
#import <React/RCTLog.h>
#import <React/RCTUIManager.h>
#import <React/RCTUIManagerObserverCoordinator.h>
#import <React/RCTUIManagerUtils.h>
#import <React/RCTViewManager.h>

#import <React/RCTBridge+Private.h>
#import <React/RCTBridge.h>
#import <React/RCTSurfacePresenterStub.h>
#import <React/RCTUtils.h>
#import <ReactCommon/CallInvoker.h>
#import <ReactCommon/RCTTurboModule.h>
#import <ReactCommon/RCTTurboModuleWithJSIBindings.h>

#import "RNGHRuntimeDecorator.h"

#import "RNGestureHandler.h"
#import "RNGestureHandlerState.h"

#import "RNGestureHandlerButton.h"

#import <React/RCTJSThread.h>
#import <jsi/jsi.h>

using namespace gesturehandler;
using namespace facebook;
using namespace react;

@interface RNGestureHandlerModule () <RCTTurboModule, RCTTurboModuleWithJSIBindings, RCTSurfacePresenterObserver>

@end

typedef void (^GestureHandlerOperation)(RNGestureHandlerManager *manager);

@implementation RNGestureHandlerModule {
  // Oparations called after views have been updated.
  NSMutableArray<GestureHandlerOperation> *_operations;

  jsi::Runtime *_rnRuntime;
  id<RCTSurfacePresenterStub> _surfacePresenter;
  int _moduleId;
  bool _uiRuntimeDecorated;
}

@synthesize viewRegistry_DEPRECATED = _viewRegistry_DEPRECATED;

// Intentionally never destroyed. A static with a destructor is torn down by exit() (e.g. from
// -[NSApplication terminate:]) while the mounting queue may still be in flushOperations, which
// reads this map - a use-after-free at quit. The OS reclaims the memory at exit.
static auto &_managers = *new std::unordered_map<int, RNGestureHandlerManager *>();

+ (RNGestureHandlerManager *)handlerManagerForModuleId:(int)moduleId
{
  // Not operator[] - that would insert a null entry on a miss.
  const auto it = _managers.find(moduleId);
  return it == _managers.end() ? nil : it->second;
}

+ (BOOL)hasModuleWithId:(int)moduleId
{
  return _managers.find(moduleId) != _managers.end();
}

RCT_EXPORT_MODULE()

+ (BOOL)requiresMainQueueSetup
{
  return YES;
}

- (void)setSurfacePresenter:(id<RCTSurfacePresenterStub>)surfacePresenter
{
  _surfacePresenter = surfacePresenter;
}

- (void)invalidate
{
  [_surfacePresenter removeObserver:self];

  RNGestureHandlerManager *handlerManager = [RNGestureHandlerModule handlerManagerForModuleId:_moduleId];

  // Clear observations before the entry is nulled - the async drop below keeps the registry
  // alive for one main-queue hop, and dropAllHandlers does not touch them.
  [handlerManager.registry removeAllObservations];

  dispatch_async(dispatch_get_main_queue(), ^{
    [handlerManager dropAllGestureHandlers];
  });

  _managers[_moduleId] = nullptr;
}

- (dispatch_queue_t)methodQueue
{
  // This module needs to be on the same queue as the UIManager to avoid
  // having to lock `_operations` and `_preOperations` since `uiManagerWillFlushUIBlocks`
  // will be called from that queue.

  // This is required as this module rely on having all the view nodes created before
  // gesture handlers can be associated with them
  return RCTGetUIManagerQueue();
}

- (void)installJSIBindingsWithRuntime:(jsi::Runtime &)rnRuntime
                          callInvoker:(const std::shared_ptr<facebook::react::CallInvoker> &)callinvoker
{
  _rnRuntime = &rnRuntime;
  __weak RNGestureHandlerModule *weakSelf = self;

  RNGHRuntimeDecorator::installRNRuntimeBindings(rnRuntime, [weakSelf](int handlerTag, int state) {
    RNGestureHandlerModule *strongSelf = weakSelf;
    if (strongSelf != nil) {
      [strongSelf setGestureState:state forHandler:handlerTag];
    }
  });
}

- (void)initialize
{
  static int nextModuleId = 0;
  _moduleId = nextModuleId++;
  _managers[_moduleId] = [[RNGestureHandlerManager alloc] initWithModuleRegistry:self.moduleRegistry
                                                                    viewRegistry:_viewRegistry_DEPRECATED];
  _operations = [NSMutableArray new];
  [_surfacePresenter addObserver:self];
}

- (void)didMountComponentsWithRootTag:(NSInteger)rootTag
{
  [[RNGestureHandlerModule handlerManagerForModuleId:_moduleId] reattachHandlersIfNeeded];
}

- (bool)tryInstallUIRuntimeBindings
{
  __weak RNGestureHandlerModule *weakSelf = self;
  const auto resolved = RNGHRuntimeDecorator::tryFindUIRuntime(*_rnRuntime);

  if (resolved.runtime == nullptr) {
    return false;
  }

  RNGHRuntimeDecorator::installUIRuntimeBindings(*resolved.runtime, [weakSelf](int handlerTag, int state) {
    RNGestureHandlerModule *strongSelf = weakSelf;
    if (strongSelf != nil) {
      [strongSelf setGestureState:state forHandler:handlerTag];
    }
  });

  return true;
}

- (void)createGestureHandler:(NSString *)handlerName handlerTag:(double)handlerTag config:(NSDictionary *)config
{
  [self addOperationBlock:^(RNGestureHandlerManager *manager) {
    [manager createGestureHandler:handlerName tag:[NSNumber numberWithDouble:handlerTag] config:config];
  }];
}

- (void)attachGestureHandler:(double)handlerTag newView:(double)viewTag actionType:(double)actionType
{
  [self addOperationBlock:^(RNGestureHandlerManager *manager) {
    [manager attachGestureHandler:[NSNumber numberWithDouble:handlerTag]
                    toViewWithTag:[NSNumber numberWithDouble:viewTag]
                   withActionType:(RNGestureHandlerActionType)[[NSNumber numberWithDouble:actionType] integerValue]];
  }];
}

- (void)setGestureHandlerConfig:(double)handlerTag newConfig:(NSDictionary *)config
{
  [self addOperationBlock:^(RNGestureHandlerManager *manager) {
    [manager setGestureHandlerConfig:[NSNumber numberWithDouble:handlerTag] config:config];
  }];
}

- (void)updateGestureHandlerConfig:(double)handlerTag newConfig:(NSDictionary *)config
{
  [self addOperationBlock:^(RNGestureHandlerManager *manager) {
    [manager updateGestureHandlerConfig:[NSNumber numberWithDouble:handlerTag] config:config];
  }];
}

- (void)configureRelations:(double)handlerTag relations:(NSDictionary *)relations
{
  [self addOperationBlock:^(RNGestureHandlerManager *manager) {
    [manager updateGestureHandlerRelations:[NSNumber numberWithDouble:handlerTag] relations:relations];
  }];
}

- (void)dropGestureHandler:(double)handlerTag
{
  [self addOperationBlock:^(RNGestureHandlerManager *manager) {
    [manager dropGestureHandler:[NSNumber numberWithDouble:handlerTag]];
  }];
}

- (void)flushOperations
{
  // On the new arch we rely on `flushOperations` for scheduling the operations on the UI thread.
  // On the old arch we rely on `uiManagerWillPerformMounting`
  RNGestureHandlerManager *manager = [RNGestureHandlerModule handlerManagerForModuleId:_moduleId];

  if (_operations.count > 0) {
    NSArray<GestureHandlerOperation> *operations = _operations;
    _operations = [NSMutableArray new];

    [self.viewRegistry_DEPRECATED addUIBlock:^(RCTViewRegistry *viewRegistry) {
      for (GestureHandlerOperation operation in operations) {
        operation(manager);
      }
    }];
  }

  if (_surfacePresenter == nil) {
    [self.viewRegistry_DEPRECATED addUIBlock:^(RCTViewRegistry *viewRegistry) {
      [manager reattachHandlersIfNeeded];
    }];
  }
}

- (nonnull NSNumber *)installUIRuntimeBindings
{
  if (!_uiRuntimeDecorated) {
    _uiRuntimeDecorated = [self tryInstallUIRuntimeBindings];
  }

  return _uiRuntimeDecorated ? @1 : @0;
}

- (nonnull NSNumber *)getModuleId
{
  return @(_moduleId);
}

- (void)setGestureState:(int)state forHandler:(int)handlerTag
{
  if (RCTIsMainQueue()) {
    [self setGestureStateSync:state forHandler:handlerTag];
  } else {
    RCTExecuteOnMainQueue(^{
      [self setGestureStateSync:state forHandler:handlerTag];
    });
  }
}

- (void)setGestureStateSync:(int)state forHandler:(int)handlerTag
{
  RCTAssertMainQueue();
  RNGestureHandlerManager *manager = [RNGestureHandlerModule handlerManagerForModuleId:_moduleId];
  RNGestureHandler *handler = [manager handlerWithTag:@(handlerTag)];

  if (handler.hostDetectorView == nil && [handler usesNativeOrVirtualDetector]) {
    @throw [NSException exceptionWithName:@"HandlerNotAttached"
                                   reason:@"Manually handled gesture had not been assigned to any detector"
                                 userInfo:nil];
  }

  if (handler != nil) {
    if (state == 1) { // FAILED
      handler.recognizer.state = RNGHGestureRecognizerStateFailed;
    } else if (state == 2) { // BEGAN
      handler.recognizer.state = RNGHGestureRecognizerStatePossible;
    } else if (state == 3) { // CANCELLED
      handler.recognizer.state = RNGHGestureRecognizerStateCancelled;
    } else if (state == 4) { // ACTIVE
      if (handler.lastState == RNGestureHandlerStateUndetermined && handler.pointerTracker.trackedPointersCount > 0) {
        [handler handleGesture:handler.recognizer inState:RNGestureHandlerStateBegan fromManualStateChange:YES];
      }

      if (handler.lastState != RNGestureHandlerStateBegan) {
        return;
      }

      [handler stopActivationBlocker];
      handler.recognizer.state = RNGHGestureRecognizerStateBegan;
      // Don't wait for the next touch move to report ACTIVE.
      [handler handleGesture:handler.recognizer inState:RNGestureHandlerStateActive fromManualStateChange:YES];
    } else if (state == 5) { // ENDED
      handler.recognizer.state = RNGHGestureRecognizerStateEnded;
    }
  }

  // if the gesture was set to finish, cancel all pointers it was tracking
  if (state == 1 || state == 3 || state == 5) {
    [handler.pointerTracker cancelPointers];
  }

  // do not send state change event when activating because it bypasses
  // shouldRequireFailureOfGestureRecognizer
  if (state != 4) {
    [handler handleGesture:handler.recognizer fromReset:NO fromManualStateChange:YES];
  }
}

#pragma mark-- Batch handling

- (void)addOperationBlock:(GestureHandlerOperation)operation
{
  [_operations addObject:operation];
}

#pragma mark Events

- (NSArray<NSString *> *)supportedEvents
{
  return @[ @"onGestureHandlerEvent", @"onGestureHandlerStateChange" ];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeRNGestureHandlerModuleSpecJSI>(params);
}

@end
