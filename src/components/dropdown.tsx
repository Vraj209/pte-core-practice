import { Select } from "@base-ui/react/select";
import { CaretDown, Check, Eraser } from "@phosphor-icons/react";
import styles from "./dropdown.module.css";

type DropdownProps<T extends string | number> = {
  label: string;
  options: { value: T; label: string; disabled?: boolean; searchLabel?: string }[];
  value?: T | null;
  defaultValue?: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  variant?: "blank" | "compact" | "standard";
  placeholder?: string;
  onClear?: () => void;
};

export function Dropdown<T extends string | number>({
  label,
  options,
  value,
  defaultValue,
  onChange,
  disabled,
  variant = "standard",
  placeholder,
  onClear,
}: DropdownProps<T>) {
  return (
    <Select.Root<T>
      items={options}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => (next === null ? onClear?.() : onChange(next))}
      disabled={disabled}
      modal={false}
    >
      <Select.Trigger
        aria-label={label}
        className={styles.trigger}
        data-variant={variant}
        data-measure={variant === "standard" ? undefined : options.map((o) => o.label).join("\n")}
      >
        <Select.Value className={styles.value} placeholder={placeholder} />
        <Select.Icon className={styles.icon}>
          <CaretDown weight="bold" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          className={styles.positioner}
          alignItemWithTrigger={false}
          align={variant === "blank" ? "start" : "end"}
          sideOffset={6}
          collisionPadding={10}
        >
          <Select.Popup className={styles.popup} aria-label={label} data-variant={variant}>
            {options.map((option) => (
              <Select.Item
                key={option.value}
                className={styles.option}
                value={option.value}
                label={option.searchLabel}
                disabled={option.disabled}
              >
                <Select.ItemText>{option.label}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check weight="bold" aria-hidden />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
            {onClear && value != null && (
              <>
                <Select.Separator className={styles.separator} />
                <Select.Item className={styles.option} value={null} label="">
                  <Select.ItemText>Clear answer</Select.ItemText>
                  <Eraser aria-hidden />
                </Select.Item>
              </>
            )}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
