import { ActionType } from '../../../ActionType';
import { PointerType } from '../../../PointerType';
import { State } from '../../../State';
import type IGestureHandler from '../../handlers/IGestureHandler';
import PanGestureHandler from '../../handlers/PanGestureHandler';
import PinchGestureHandler from '../../handlers/PinchGestureHandler';
import RotationGestureHandler from '../../handlers/RotationGestureHandler';
import TapGestureHandler from '../../handlers/TapGestureHandler';
import type { AdaptedEvent, Config } from '../../interfaces';
import { EventTypes } from '../../interfaces';
import EventManager from '../EventManager';
import type { GestureHandlerDelegate } from '../GestureHandlerDelegate';
import GestureHandlerOrchestrator from '../GestureHandlerOrchestrator';
import InteractionManager from '../InteractionManager';

// Feeds a handler the way `PointerEventManager` does, without a DOM.
class TestEventManager extends EventManager<unknown> {
  public registerListeners = jest.fn();
  public unregisterListeners = jest.fn();

  protected mapEvent(): never {
    throw new Error('Test event manager does not map events');
  }

  public pointerDown() {
    if (++this.activePointersCounter > 1) {
      this.onPointerAdd(touchEvent(EventTypes.ADDITIONAL_POINTER_DOWN));
    } else {
      this.onPointerDown(touchEvent(EventTypes.DOWN));
    }
  }

  public pointerUp() {
    if (--this.activePointersCounter > 0) {
      this.onPointerRemove(touchEvent(EventTypes.ADDITIONAL_POINTER_UP));
    } else {
      this.onPointerUp(touchEvent(EventTypes.UP));
    }
  }
}

function touchEvent(eventType: EventTypes): AdaptedEvent {
  return {
    x: 10,
    y: 10,
    offsetX: 10,
    offsetY: 10,
    pointerId: 0,
    eventType,
    pointerType: PointerType.TOUCH,
    time: 0,
  };
}

type HandlerClass =
  | typeof TapGestureHandler
  | typeof PinchGestureHandler
  | typeof RotationGestureHandler
  | typeof PanGestureHandler;

type HandlerInstance = InstanceType<HandlerClass>;

function createHandler(
  HandlerType: HandlerClass,
  handlerTag: number,
  config: Partial<Config> = {}
) {
  const states: State[] = [];
  const manager = new TestEventManager({});
  const delegate = {
    view: {},
    init: jest.fn(),
    detach: jest.fn(),
    reset: jest.fn(() => manager.resetManager()),
    onEnabledChange: jest.fn(),
    updateDOM: jest.fn(),
    onBegin: jest.fn(),
    onActivate: jest.fn(),
    onFail: jest.fn(),
    onCancel: jest.fn(),
    onEnd: jest.fn(),
    isPointerInBounds: jest.fn().mockReturnValue(true),
    measureView: jest.fn().mockReturnValue({
      pageX: 0,
      pageY: 0,
      width: 100,
      height: 100,
    }),
    absoluteToLocal: jest.fn((x: number, y: number) => ({ x, y })),
  } as unknown as GestureHandlerDelegate<unknown, IGestureHandler>;

  const handler = new HandlerType(delegate);
  handler.handlerTag = handlerTag;
  handler.init(
    handlerTag,
    {
      current: {
        onGestureHandlerStateChange: (event: {
          nativeEvent: { state: State };
        }) => states.push(event.nativeEvent.state),
        onGestureHandlerEvent: jest.fn(),
      },
    } as never,
    ActionType.JS_FUNCTION_OLD_API
  );
  handler.setGestureConfig({ enabled: true, ...config });
  handler.attachEventManager(manager);

  return { handler, manager, states };
}

function waitFor(handler: HandlerInstance, other: HandlerInstance) {
  InteractionManager.instance.configureInteractions(
    handler as unknown as IGestureHandler,
    { waitFor: [other] } as never
  );
}

async function flushMicrotasks() {
  await Promise.resolve();
}

afterEach(() => {
  // The orchestrator and the interaction manager are singletons.
  const orchestrator = GestureHandlerOrchestrator.instance as unknown as {
    gestureHandlers: unknown[];
    awaitingHandlers: unknown[];
    awaitingHandlersTags: Set<number>;
  };
  orchestrator.gestureHandlers = [];
  orchestrator.awaitingHandlers = [];
  orchestrator.awaitingHandlersTags = new Set();
  InteractionManager.instance.reset();
});

describe('GestureHandlerOrchestrator handlers waiting for an idle handler', () => {
  test.each([
    ['Pinch', PinchGestureHandler, {}],
    ['Rotation', RotationGestureHandler, {}],
    ['Pan with two pointers', PanGestureHandler, { minPointers: 2 }],
  ] as const)(
    'a Tap waiting for %s fires after a single-pointer tap',
    async (_name, OtherHandler, otherConfig) => {
      const tap = createHandler(TapGestureHandler, 1);
      const other = createHandler(OtherHandler, 2, otherConfig);
      waitFor(tap.handler, other.handler);

      // A second tap makes sure the first one did not park the handler.
      for (let i = 0; i < 2; i++) {
        tap.states.length = 0;

        tap.manager.pointerDown();
        other.manager.pointerDown();
        tap.manager.pointerUp();
        other.manager.pointerUp();
        await flushMicrotasks();

        expect(tap.states).toEqual([State.BEGAN, State.ACTIVE, State.END]);
      }
    }
  );

  test('the Tap fires when the other handler is released first', async () => {
    const tap = createHandler(TapGestureHandler, 1);
    const pinch = createHandler(PinchGestureHandler, 2);
    waitFor(tap.handler, pinch.handler);

    tap.manager.pointerDown();
    pinch.manager.pointerDown();
    pinch.manager.pointerUp();
    tap.manager.pointerUp();
    await flushMicrotasks();

    expect(tap.states).toEqual([State.BEGAN, State.ACTIVE, State.END]);
  });

  test('the Tap keeps waiting while the other handler still tracks a pointer', async () => {
    const tap = createHandler(TapGestureHandler, 1);
    const pinch = createHandler(PinchGestureHandler, 2);
    waitFor(tap.handler, pinch.handler);

    // The second finger lands on the pinch's view only, so it never ends.
    tap.manager.pointerDown();
    pinch.manager.pointerDown();
    tap.manager.pointerUp();
    await flushMicrotasks();

    expect(tap.states).toEqual([State.BEGAN]);

    pinch.manager.pointerUp();
    await flushMicrotasks();

    expect(tap.states).toEqual([State.BEGAN, State.ACTIVE, State.END]);
  });
});
