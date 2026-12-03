import { ActionType } from '../../../ActionType';
import { PointerType } from '../../../PointerType';
import { State } from '../../../State';
import type { AdaptedEvent } from '../../interfaces';
import { EventTypes } from '../../interfaces';
import type { GestureHandlerDelegate } from '../../tools/GestureHandlerDelegate';
import GestureHandlerOrchestrator from '../../tools/GestureHandlerOrchestrator';
import FlingGestureHandler from '../FlingGestureHandler';
import type IGestureHandler from '../IGestureHandler';

class TestFlingGestureHandler extends FlingGestureHandler {
  public pointerDown(event: AdaptedEvent): void {
    this.onPointerDown(event);
  }

  public pointerUp(event: AdaptedEvent): void {
    this.onPointerUp(event);
  }
}

function touchEvent(
  eventType: EventTypes,
  x: number,
  y: number,
  time: number
): AdaptedEvent {
  return {
    x,
    y,
    offsetX: x,
    offsetY: y,
    pointerId: 0,
    eventType,
    pointerType: PointerType.TOUCH,
    time,
  };
}

function createHandler() {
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

  const handler = new TestFlingGestureHandler(delegate);
  handler.init(1, { current: {} } as never, ActionType.JS_FUNCTION_OLD_API);

  // The full event pipeline is not under test, silence event emission.
  handler.sendEvent = jest.fn();

  return handler;
}

describe('FlingGestureHandler max duration timeout', () => {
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

  function startNextGesture(handler: TestFlingGestureHandler) {
    // The orchestrator resets the handler once the previous gesture finished.
    if (handler.state !== State.UNDETERMINED) {
      handler.reset();
    }

    handler.pointerDown(touchEvent(EventTypes.DOWN, 100, 100, 0));
  }

  test('a failed fling does not fail the next one', () => {
    const handler = createHandler();
    handler.setGestureConfig({ enabled: true });

    // A tap: the pointer goes up without moving, so the fling fails.
    handler.pointerDown(touchEvent(EventTypes.DOWN, 100, 100, 0));
    handler.pointerUp(touchEvent(EventTypes.UP, 100, 100, 50));
    expect(handler.state).toBe(State.FAILED);

    jest.advanceTimersByTime(500);
    startNextGesture(handler);
    expect(handler.state).toBe(State.BEGAN);

    // The first gesture's 800 ms limit has passed, the second one's has not.
    jest.advanceTimersByTime(400);
    expect(handler.state).toBe(State.BEGAN);

    // The second gesture's own limit still applies.
    jest.advanceTimersByTime(400);
    expect(handler.state).not.toBe(State.BEGAN);
  });

  test('a cancelled fling does not fail the next one', () => {
    const handler = createHandler();
    handler.setGestureConfig({ enabled: true });

    handler.pointerDown(touchEvent(EventTypes.DOWN, 100, 100, 0));
    handler.cancel();
    expect(handler.state).toBe(State.CANCELLED);

    jest.advanceTimersByTime(500);
    startNextGesture(handler);
    expect(handler.state).toBe(State.BEGAN);

    jest.advanceTimersByTime(400);
    expect(handler.state).toBe(State.BEGAN);
  });
});
