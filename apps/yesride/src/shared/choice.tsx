import { Label, ListBox, Select } from "@heroui/react";

type Option = { id: string; label: string };
type Props = {
  label: string;
  name?: string;
  options: Option[];
  value?: string;
  defaultValue?: string;
  onChange?: (id: string) => void;
};

export function Choice({ label, name, options, value, defaultValue, onChange }: Props) {
  return (
    <Select
      fullWidth
      name={name}
      className="ride-choice"
      aria-label={label}
      {...(value === undefined ? { defaultValue: defaultValue || options[0]?.id } : { value })}
      onChange={(key) => {
        if (key != null) onChange?.(String(key));
      }}
    >
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox items={options}>
          {(item) => (
            <ListBox.Item id={item.id} textValue={item.label}>
              {item.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          )}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

export function VehicleChoice({ initial }: { initial?: string | null }) {
  const vehicles = [
    { id: "bicycle", label: "Bicycle" },
    { id: "ebike", label: "E-bike" },
    { id: "scooter", label: "Scooter" },
    { id: "car", label: "Car" },
  ];
  if (initial && !vehicles.some((v) => v.id === initial)) vehicles.push({ id: initial, label: initial });
  return <Choice name="vehicleType" label="Vehicle" defaultValue={initial || "bicycle"} options={vehicles} />;
}
