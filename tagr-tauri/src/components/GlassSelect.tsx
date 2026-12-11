import { Fragment } from "react";
import { Select } from "@radix-ui/themes";
import "./glass-select.css";

export type GlassSelectOption = {
  value: string;
  label: string;
  /** Draws a divider after this option. */
  dividerAfter?: boolean;
};

type GlassSelectProps = {
  value: string;
  options: GlassSelectOption[];
  onValueChange: (value: string) => void;
  ariaLabel: string;
};

export function GlassSelect({ value, options, onValueChange, ariaLabel }: GlassSelectProps) {
  return (
    <Select.Root value={value} onValueChange={onValueChange}>
      <Select.Trigger className="glass-select__trigger" aria-label={ariaLabel} />
      <Select.Content className="glass-select__content" position="popper" sideOffset={6}>
        {options.map((option) => (
          <Fragment key={option.value}>
            <Select.Item value={option.value}>{option.label}</Select.Item>
            {option.dividerAfter && <Select.Separator />}
          </Fragment>
        ))}
      </Select.Content>
    </Select.Root>
  );
}
