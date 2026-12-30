import { Label, ListBox, Select } from '@heroui/react'

type ChoiceProps = {
    options: {
        id: string | number
        label: string | number
        disabled?: boolean
    }[]
    label?: string
    'aria-label'?: string
    className?: string
    name?: string
    required?: boolean
    value?: string | number
    defaultValue?: string | number
    onChange?: (id: string) => void
}

export function Choice({
    options,
    name,
    label,
    required,
    value,
    defaultValue,
    onChange,
    className,
    'aria-label': ariaLabel,
}: ChoiceProps) {
    const empty = options.find((o) => o.id === '' && (required || o.disabled))
    const items = options.filter((o) => o !== empty)
    const key = (id: string | number | undefined) =>
        id == null || (empty && id === '') ? null : String(id)
    const selection =
        value === undefined
            ? {
                  defaultValue: key(
                      defaultValue ?? options.find((o) => !o.disabled)?.id,
                  ),
              }
            : { value: key(value) }
    return (
        <Select
            {...selection}
            name={name}
            isRequired={required}
            className="yp-choice"
            aria-label={ariaLabel ?? label}
            placeholder={empty ? String(empty.label) : undefined}
            onChange={(id) => {
                if (id != null) onChange?.(String(id))
            }}
        >
            {label && <Label>{label}</Label>}
            <Select.Trigger
                data-choice={ariaLabel ?? label}
                data-field={name}
                className={className}
            >
                <Select.Value />
                <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
                <ListBox>
                    {items.map(({ id, label: text, disabled }) => (
                        <ListBox.Item
                            key={id}
                            id={String(id)}
                            data-option={String(id)}
                            isDisabled={disabled}
                            textValue={String(text)}
                        >
                            {text}
                            <ListBox.ItemIndicator />
                        </ListBox.Item>
                    ))}
                </ListBox>
            </Select.Popover>
        </Select>
    )
}
