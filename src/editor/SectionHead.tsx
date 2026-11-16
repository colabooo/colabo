import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** 24px icon-only button; `label` is its accessible name and tooltip. */
export function IconButton({ icon, label, onClick, disabled }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean }) {
  return <button className="icon-btn" aria-label={label} title={label} disabled={disabled} onClick={onClick}><Icon name={icon} /></button>;
}

/** Inspector section title row; `+`/`−` (and any `children` buttons) sit at the right end. */
export function SectionHead({ title, onAdd, onRemove, addLabel, removeLabel, children }: {
  title: string;
  onAdd?: () => void;
  onRemove?: () => void;
  addLabel?: string;
  removeLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div className="section-head">
      <h3>{title}</h3>
      {children}
      {onAdd && <IconButton icon="plus" label={addLabel!} onClick={onAdd} />}
      {onRemove && <IconButton icon="minus" label={removeLabel!} onClick={onRemove} />}
    </div>
  );
}
