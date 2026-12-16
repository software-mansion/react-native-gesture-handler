import { ActionType } from '../../../ActionType';
import { PointerType } from '../../../PointerType';
import { State } from '../../../State';
import type { AdaptedEvent } from '../../interfaces';
import { EventTypes } from '../../interfaces';
import type { GestureHandlerDelegate } from '../../tools/GestureHandlerDelegate';
import GestureHandlerOrchestrator from '../../tools/GestureHandlerOrchestrator';
import type IGestureHandler from '../IGestureHandler';
import LongPressGestureHandler from '../LongPressGestureHandler';

class TestLongPressGestureHandler extends LongPressGestureHandler {
  public pointerDown(event: AdaptedEvent): void {
    this.onPointerDown(event);
  }

  public pointerAdd(event: AdaptedEvent): void {
    this.onPointerAdd(event);
  }

  public pointerMove(event: AdaptedEvent): void {
    this.onPointerMove(event);
  }

  public pointerRemove(event: AdaptedEvent): void {
    this.onPointerRemove(event);
  }
}

function touchEvent(pointerId: number, x: number, y: number): AdaptedEvent {
  return {
    x,
    y,
    offsetX: x,
    offsetY: y,
    pointerId,
    eventType: EventTypes.DOWN,
    pointerType: PointerType.TOUCH,
    time: 0,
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

  const handler = new TestLongPressGestureHandler(delegate);
  handler.init(1, { current: {} } as never, ActionType.JS_FUNCTION_OLD_API);

  // The full event pipeline is not under test, silence event emission.
  handler.sendEvent = jest.fn();

  return handler;
}

describe('LongPressGestureHandler config reset', () => {
  afterEach(() => {
    // The orchestrator is a singleton, drop handlers recorded by the test.
    (
      GestureHandlerOrchestrator.instance as unknown as {
        gestureHandlers: IGestureHandler[];
      }
    ).gestureHandlers = [];
  });

  test('a config without numberOfPointers restores the single pointer default', () => {
    const handler = createHandler();

    handler.setGestureConfig({
      enabled: true,
      minDurationMs: 0,
      numberOfPointers: 2,
    });
    handler.setGestureConfig({ enabled: true, minDurationMs: 0 });

    handler.pointerDown(touchEvent(0, 100, 100));

    expect(handler.state).toBe(State.ACTIVE);
  });

  test('numberOfPointers still applies while it stays in the config', () => {
    const handler = createHandler();

    handler.setGestureConfig({
      enabled: true,
      minDurationMs: 0,
      numberOfPointers: 2,
    });

    handler.pointerDown(touchEvent(0, 100, 100));

    expect(handler.state).toBe(State.BEGAN);
  });
});

describe('LongPressGestureHandler context menu', () => {
  afterEach(() => {
    (
      GestureHandlerOrchestrator.instance as unknown as {
        gestureHandlers: IGestureHandler[];
      }
    ).gestureHandlers = [];
  });

  test('blocks the context menu unless enableContextMenu is set', () => {
    const handler = createHandler();
    handler.setGestureConfig({ enabled: true });

    expect(handler.enableContextMenu).toBe(false);

    handler.updateGestureConfig({ enabled: true, enableContextMenu: true });
    expect(handler.enableContextMenu).toBe(true);

    // The detector sends `null` once the prop is removed.
    handler.updateGestureConfig({ enabled: true, enableContextMenu: null });
    expect(handler.enableContextMenu).toBe(false);
  });
});

describe('LongPressGestureHandler pointer removal', () => {
  afterEach(() => {
    (
      GestureHandlerOrchestrator.instance as unknown as {
        gestureHandlers: IGestureHandler[];
      }
    ).gestureHandlers = [];
  });

  function activateWithTwoPointers() {
    const handler = createHandler();

    handler.setGestureConfig({
      enabled: true,
      minDurationMs: 0,
      numberOfPointers: 2,
    });

    handler.pointerDown(touchEvent(0, 100, 100));
    handler.pointerAdd(touchEvent(1, 200, 100));

    return handler;
  }

  test('lifting one pointer of an active gesture does not count as movement', () => {
    const handler = activateWithTwoPointers();
    expect(handler.state).toBe(State.ACTIVE);

    handler.pointerRemove(touchEvent(1, 200, 100));
    handler.pointerMove(touchEvent(0, 102, 100));

    expect(handler.state).toBe(State.ACTIVE);
  });

  test('maxDist is measured from the remaining pointers after one is lifted', () => {
    const handler = activateWithTwoPointers();

    handler.pointerRemove(touchEvent(1, 200, 100));
    handler.pointerMove(touchEvent(0, 140, 100));

    expect(handler.state).toBe(State.CANCELLED);
  });
});
