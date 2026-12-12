import { Reanimated } from '../../../../handlers/gestures/reanimatedWrapper';
import type {
  GestureEvent,
  HandlerData,
  WithSharedValue,
} from '../../../types';
import { SingleGestureName } from '../../../types';
import { useGesture } from '../../useGesture';
import {
  getChangeEventCalculator,
  splitSingleOffset,
  useClonedAndRemappedConfig,
} from '../../utils';
import type {
  OffsetProps,
  PanExtendedHandlerData,
  PanGesture,
  PanGestureConfig,
  PanGestureInternalConfig,
  PanGestureInternalProperties,
  PanGestureProperties,
  PanHandlerData,
} from './PanTypes';

const PanPropsMapping = new Map<
  keyof PanGestureProperties,
  keyof PanGestureInternalProperties
>([
  ['minDistance', 'minDist'],
  ['averageTouches', 'avgTouches'],
]);

function validateOffsetsArray(
  offsets: WithSharedValue<number | [number, number] | undefined>,
  propName: string
) {
  if (offsets === undefined) {
    return;
  }

  if (!Array.isArray(offsets)) {
    return;
  }

  // Shared values must not be read while rendering, so only plain numbers are
  // validated here.
  const [offsetStart, offsetEnd] = offsets;

  if (
    (typeof offsetStart === 'number' && offsetStart > 0) ||
    (typeof offsetEnd === 'number' && offsetEnd < 0)
  ) {
    throw new Error(
      `First element of ${propName} should be negative, and the second one should be positive`
    );
  }
}

function validatePanConfig(config: PanGestureConfig) {
  validateOffsetsArray(config.activeOffsetX, 'activeOffsetX');
  validateOffsetsArray(config.activeOffsetY, 'activeOffsetY');
  validateOffsetsArray(config.failOffsetX, 'failOffsetX');
  validateOffsetsArray(config.failOffsetY, 'failOffsetY');

  if (
    config.minDistance !== undefined &&
    (config.failOffsetX !== undefined || config.failOffsetY !== undefined)
  ) {
    throw new Error(
      `It is not supported to use minDistance with failOffsetX or failOffsetY, use activeOffsetX and activeOffsetY instead`
    );
  }

  if (
    config.minDistance !== undefined &&
    (config.activeOffsetX !== undefined || config.activeOffsetY !== undefined)
  ) {
    throw new Error(
      `It is not supported to use minDistance with activeOffsetX or activeOffsetY`
    );
  }
}

function transformOffsetProp(
  config: PanGestureConfig & PanGestureInternalConfig,
  propName: keyof OffsetProps
) {
  const propValue = config[propName];

  if (propValue === undefined) {
    return;
  }

  if (Array.isArray(propValue)) {
    config[`${propName}Start`] = propValue[0];
    config[`${propName}End`] = propValue[1];
  } else if (Reanimated?.isSharedValue(propValue)) {
    const [start, end] = splitSingleOffset(propValue.value as number);

    config[`${propName}Start`] = start;
    config[`${propName}End`] = end;

    return;
  } else {
    const suffix = (propValue as number) < 0 ? 'Start' : 'End';
    config[`${propName}${suffix}`] = propValue;
  }

  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete config[propName];
}

function diffCalculator(
  current: HandlerData<PanExtendedHandlerData>,
  previous: HandlerData<PanExtendedHandlerData> | null
) {
  'worklet';
  return {
    changeX: previous
      ? current.translationX - previous.translationX
      : current.translationX,
    changeY: previous
      ? current.translationY - previous.translationY
      : current.translationY,
  };
}

function fillInDefaultValues(event: GestureEvent<PanExtendedHandlerData>) {
  'worklet';

  event.changeX = 0;
  event.changeY = 0;
}

function transformPanProps(
  config: PanGestureConfig & PanGestureInternalConfig
) {
  transformOffsetProp(config, 'activeOffsetY');
  transformOffsetProp(config, 'failOffsetX');
  transformOffsetProp(config, 'failOffsetY');
  transformOffsetProp(config, 'activeOffsetX');

  config.changeEventCalculator = getChangeEventCalculator(diffCalculator);
  config.fillInDefaultValues = fillInDefaultValues;

  return config;
}

const EMPTY_PAN_CONFIG: PanGestureConfig = {};

export function usePanGesture(
  config: PanGestureConfig = EMPTY_PAN_CONFIG
): PanGesture {
  if (__DEV__) {
    validatePanConfig(config);
  }

  const panConfig = useClonedAndRemappedConfig<
    PanGestureProperties,
    PanHandlerData,
    PanGestureInternalProperties,
    PanExtendedHandlerData
  >(config, PanPropsMapping, transformPanProps);

  return useGesture<
    PanGestureInternalProperties,
    PanHandlerData,
    PanExtendedHandlerData
  >(SingleGestureName.Pan, panConfig);
}
