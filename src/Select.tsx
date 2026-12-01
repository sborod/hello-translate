import { createEffect, For } from 'solid-js';

type Option = { value: string; label: string; disabled?: boolean };

interface Props {
  value: string;
  options: readonly Option[];
  disabled?: boolean;
  class?: string;
  'aria-label'?: string;
  onChange(value: string): void;
}

export default function Select(props: Props) {
  let element!: HTMLSelectElement;
  // Native selects can fall back to the first option when options arrive
  // asynchronously or are replaced. Reapply the signal after DOM updates,
  // even if the selected value itself has not changed.
  createEffect(() => {
    const options = props.options;
    const value = props.value;
    if (options.some(option => option.value === value)) element.value = value;
    else element.selectedIndex = -1;
  });
  return (
    <select ref={element} aria-label={props['aria-label']} class={props.class} disabled={props.disabled}
      onChange={e => props.onChange(e.currentTarget.value)}>
      <For each={props.options}>{option =>
        <option value={option.value} disabled={option.disabled} selected={option.value === props.value}>{option.label}</option>
      }</For>
    </select>
  );
}
