import type {
  ComposedGesture,
  ExternalRelations,
  Gesture,
  GestureRelations,
} from '../../types';

export function isComposedGesture<TConfig, THandlerData>(
  gesture: Gesture<TConfig, THandlerData> | ComposedGesture
): gesture is ComposedGesture {
  return 'handlerTags' in gesture;
}

function extractHandlerTags(
  otherHandler: Gesture | Gesture[] | undefined
): number[] {
  if (!otherHandler) {
    return [];
  }

  let otherTags: number[];

  if (Array.isArray(otherHandler)) {
    otherTags = otherHandler.flatMap((gesture: Gesture) =>
      isComposedGesture(gesture) ? gesture.handlerTags : [gesture.handlerTag]
    );
  } else {
    otherTags = isComposedGesture(otherHandler)
      ? otherHandler.handlerTags
      : [otherHandler.handlerTag];
  }

  return otherTags;
}

function forEachSimultaneousList(
  otherHandler: Gesture | Gesture[] | undefined,
  callback: (simultaneousHandlers: number[]) => void
) {
  if (!otherHandler) {
    return;
  }

  const processSingleGesture = (gesture: Gesture) => {
    callback(
      isComposedGesture(gesture)
        ? gesture.externalSimultaneousHandlers
        : gesture.gestureRelations.simultaneousHandlers
    );
  };

  if (Array.isArray(otherHandler)) {
    otherHandler.forEach(processSingleGesture);
  } else {
    processSingleGesture(otherHandler);
  }
}

export function makeSimultaneousWithSymmetric(
  otherHandler: Gesture | Gesture[] | undefined,
  handlerTag: number
) {
  forEachSimultaneousList(otherHandler, (simultaneousHandlers) => {
    if (!simultaneousHandlers.includes(handlerTag)) {
      simultaneousHandlers.push(handlerTag);
    }
  });
}

export function removeSimultaneousWithSymmetric(
  otherHandler: Gesture | Gesture[] | undefined,
  handlerTag: number
) {
  forEachSimultaneousList(otherHandler, (simultaneousHandlers) => {
    const index = simultaneousHandlers.indexOf(handlerTag);

    if (index !== -1) {
      simultaneousHandlers.splice(index, 1);
    }
  });
}

export function prepareRelations(
  relations: ExternalRelations,
  handlerTag: number
): GestureRelations {
  makeSimultaneousWithSymmetric(relations.simultaneousWith, handlerTag);

  return {
    simultaneousHandlers: extractHandlerTags(relations.simultaneousWith),
    waitFor: extractHandlerTags(relations.requireToFail),
    blocksHandlers: extractHandlerTags(relations.block),
  };
}

export function containsDuplicates(tags: number[]) {
  return new Set(tags).size !== tags.length;
}
