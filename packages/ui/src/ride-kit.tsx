import type { ReactNode, ComponentType } from "react";

type Action = {
  label: string;
  icon: ReactNode;
  active?: boolean;
  onSelect: () => void;
  primary?: boolean;
};
export function createRideKit(
  Button: ComponentType<{ className?: string; type: "button"; onPress: () => void; children: ReactNode }>,
) {
  function FloatingNavigation({ actions }: { actions: Action[] }) {
    return (
      <nav className="ride-nav" aria-label="Main">
        {actions.map((a) => (
          <Button
            data-yp-control=""
            type="button"
            className={a.primary ? "power" : ""}
            key={a.label}
            onPress={a.onSelect}
            aria-label={a.label}
            aria-current={a.active && !a.primary ? "page" : undefined}
            aria-pressed={a.primary ? a.active : undefined}
          >
            {a.icon}
            {!a.primary && <span>{a.label}</span>}
          </Button>
        ))}
      </nav>
    );
  }
  function MenuRow({
    label,
    icon,
    detail,
    onSelect,
  }: {
    label: string;
    icon: ReactNode;
    detail?: ReactNode;
    onSelect: () => void;
  }) {
    return (
      <Button data-yp-control="" type="button" className="menu-row" onPress={onSelect}>
        {icon}
        <span>{label}</span>
        {detail}
        <span aria-hidden>›</span>
      </Button>
    );
  }
  function Segment({
    items,
    value,
    select,
  }: {
    items: string[];
    value: string;
    select: (value: string) => void;
  }) {
    return (
      <div className="segment">
        {items.map((label) => (
          <Button
            data-yp-control=""
            key={label}
            type="button"
            aria-pressed={value === label}
            onPress={() => select(label)}
          >
            {label}
          </Button>
        ))}
      </div>
    );
  }

  return { FloatingNavigation, MenuRow, Segment };
}
