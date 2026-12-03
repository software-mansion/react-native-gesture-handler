/* eslint-disable @typescript-eslint/no-unused-vars */
import type {
  LegacyPressableProps,
  PressableProps,
} from '../src/components/Pressable';

// Instantiate with a conditional type that resolves to `true` — a `false`
// result fails type-checking at the use site.
type StaticAssert<T extends true> = T;

// Names of the optional members of `T` that refuse an explicit `undefined`
// under `exactOptionalPropertyTypes`.
type OptionalKeysRefusingUndefined<T> = {
  [K in keyof T]-?: object extends Pick<T, K>
    ? Record<K, undefined> extends Pick<T, K>
      ? never
      : K
    : never;
}[keyof T];

// A wrapper passes its own optional props on (`<Pressable disabled={disabled} />`),
// so every optional prop has to take an explicit `undefined`.
type PressablePropsTakeUndefined = StaticAssert<
  OptionalKeysRefusingUndefined<PressableProps> extends never ? true : false
>;

type LegacyPressablePropsTakeUndefined = StaticAssert<
  OptionalKeysRefusingUndefined<LegacyPressableProps> extends never
    ? true
    : false
>;
