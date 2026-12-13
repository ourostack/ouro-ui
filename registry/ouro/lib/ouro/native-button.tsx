import type { ButtonHTMLAttributes, JSX, KeyboardEvent, MouseEvent, PointerEvent, Ref } from "react";

export type NativeButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "ref"> & {
  ref?: Ref<HTMLButtonElement> | Ref<HTMLElement>;
  /** Keeps a disabled button focusable: it sets `aria-disabled` instead of the `disabled` attribute. */
  focusableWhenDisabled?: boolean;
};

/**
 * A native `<button>` with the disabled handling Ouro's controls share: it
 * defaults to `type="button"`, marks a disabled button with `data-disabled`,
 * and, with `focusableWhenDisabled`, keeps it focusable with `aria-disabled`
 * while its click, press and key handlers stay silent.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @example
 * <NativeButton disabled focusableWhenDisabled onClick={save}>Save</NativeButton>
 */
export function NativeButton({ disabled = false, focusableWhenDisabled = false, type = "button", onClick, onMouseDown, onKeyDown, onKeyUp, onPointerDown, ref, ...rest }: NativeButtonProps): JSX.Element {
  const keep = disabled && focusableWhenDisabled;
  return (
    <button
      {...rest}
      ref={ref as Ref<HTMLButtonElement>}
      type={type}
      disabled={disabled && !focusableWhenDisabled}
      aria-disabled={keep ? true : rest["aria-disabled"]}
      data-disabled={disabled ? "" : rest["data-disabled" as keyof typeof rest]}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (disabled) event.preventDefault();
        else onClick?.(event);
      }}
      onMouseDown={(event: MouseEvent<HTMLButtonElement>) => {
        if (!disabled) onMouseDown?.(event);
      }}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (disabled) event.preventDefault();
        else onPointerDown?.(event);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        if (!disabled) onKeyDown?.(event);
        else if (keep && event.key !== "Tab") event.preventDefault();
      }}
      onKeyUp={(event: KeyboardEvent<HTMLButtonElement>) => {
        if (!disabled) onKeyUp?.(event);
      }}
    />
  );
}
