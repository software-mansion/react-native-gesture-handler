import { ActionType } from '../../../ActionType';
import { PointerType } from '../../../PointerType';
import { State } from '../../../State';
import type { AdaptedEvent, Config } from '../../interfaces';
import { EventTypes } from '../../interfaces';
import type { GestureHandlerDelegate } from '../../tools/GestureHandlerDelegate';
import GestureHandlerOrchestrator from '../../tools/GestureHandlerOrchestrator';
import type IGestureHandler from '../IGestureHandler';
import TapGestureHandler from '../TapGestureHandler';

class TestTapGestureHandler extends TapGestureHandler {
  public pointerDown(event: AdaptedEvent): void {
    this.onPointerDown(event);
  }

  public pointerUp(event: AdaptedEvent): void {
    this.onPointerUp(event);
  }

  public pointerAdd(event: AdaptedEvent): void {
    this.onPointerAdd(event);
  }

  public pointerRemove(event: AdaptedEvent): void {
    this.onPointerRemove(event);
  }
}

function pointerEvent(
  eventType: EventTypes,
  x: number,
  y: number,
  pointerId = 0
): AdaptedEvent {
  return {
    x,
    y,
    offsetX: x,
    offsetY: y,
    pointerId,
    eventType,
    pointerType: PointerType.TOUCH,
    time: 0,
  };
}

function createHandler(config: Omit<Config, 'enabled'>) {
  const delegate = {
    init: jest.fn(),
    detach: jest.fn(),
    reset: jest.fn(),
    onActivate: jest.fn(),
    onFail: jest.fn(),
    onCancel: jest.fn(),
    onEnd: jest.fn(),
    onEnabledChange: jest.fn(),
    updateDOM: jest.fn(),
  } as unknown as GestureHandlerDelegate<unknown, IGestureHandler>;

  const handler = new TestTapGestureHandler(delegate);
  handler.init(1, { current: {} } as never, ActionType.JS_FUNCTION_OLD_API);
  handler.setGestureConfig({ enabled: true, ...config });

  // The full event pipeline is not under test, silence event emission.
  handler.sendEvent = jest.fn();

  return handler;
}

function tap(handler: TestTapGestureHandler, x: number, y: number) {
  handler.pointerDown(pointerEvent(EventTypes.DOWN, x, y));
  handler.pointerUp(pointerEvent(EventTypes.UP, x, y));
}

describe('TapGestureHandler with multiple taps', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    // The orchestrator is a singleton, drop handlers recorded by the test.
    (
      GestureHandlerOrchestrator.instance as unknown as {
        gestureHandlers: IGestureHandler[];
      }
    ).gestureHandlers = [];
  });

  test('a second tap within maxDist of the first one activates', () => {
    const handler = createHandler({ numberOfTaps: 2, maxDist: 10 });

    tap(handler, 100, 100);
    expect(handler.state).toBe(State.BEGAN);

    tap(handler, 105, 105);
    expect(handler.state).toBe(State.END);
  });

  test('a second tap farther than maxDist from the first one fails', () => {
    const handler = createHandler({ numberOfTaps: 2, maxDist: 10 });

    tap(handler, 100, 100);
    expect(handler.state).toBe(State.BEGAN);

    handler.pointerDown(pointerEvent(EventTypes.DOWN, 200, 200));
    expect(handler.state).toBe(State.FAILED);
  });

  test('a second tap farther than maxDeltaX from the first one fails', () => {
    const handler = createHandler({ numberOfTaps: 2, maxDeltaX: 10 });

    tap(handler, 100, 100);
    expect(handler.state).toBe(State.BEGAN);

    handler.pointerDown(pointerEvent(EventTypes.DOWN, 150, 100));
    expect(handler.state).toBe(State.FAILED);
  });

  test('a repeated two-pointer tap at the same positions activates', () => {
    const handler = createHandler({
      numberOfTaps: 2,
      minPointers: 2,
      maxDist: 10,
    });

    const twoPointerTap = () => {
      handler.pointerDown(pointerEvent(EventTypes.DOWN, 100, 100, 0));
      handler.pointerAdd(
        pointerEvent(EventTypes.ADDITIONAL_POINTER_DOWN, 140, 100, 1)
      );
      handler.pointerRemove(
        pointerEvent(EventTypes.ADDITIONAL_POINTER_UP, 100, 100, 0)
      );
      handler.pointerUp(pointerEvent(EventTypes.UP, 140, 100, 1));
    };

    twoPointerTap();
    expect(handler.state).toBe(State.BEGAN);

    twoPointerTap();
    expect(handler.state).toBe(State.END);
  });
});
