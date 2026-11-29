import { Download, Send, Tablet, X } from "lucide-react";
import type {
  PaperworkAction,
  PaperworkActionId,
} from "@/lib/paperwork-actions";
import { paperworkActions } from "@/lib/paperwork-actions";
import styles from "./paperwork-action-bar.module.css";

type Binding = {
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  target?: "_blank";
  download?: boolean;
};
const icons: Partial<Record<PaperworkActionId, typeof Download>> = {
  download: Download,
  onsite: Tablet,
  portal: Send,
  close: X,
};

export default function PaperworkActionBar({
  actions,
  bindings,
  className = "",
  buttonClassName,
  primaryClassName,
  disabled = false,
}: {
  actions: readonly PaperworkAction[];
  bindings: Partial<Record<PaperworkActionId, Binding>>;
  className?: string;
  buttonClassName?: string;
  primaryClassName?: string;
  disabled?: boolean;
}) {
  // Normalize even externally supplied descriptors through the same registry.
  const ordered = paperworkActions(actions.map((action) => action.id));
  return (
    <div className={`${styles.actions} ${className}`} data-paperwork-actions>
      {ordered.map(({ id }) => {
        const action = actions.find((candidate) => candidate.id === id)!;
        const binding = bindings[id];
        if (!binding || (!binding.href && !binding.onClick)) return null;
        const Icon = icons[id];
        const content = (
          <>
            {Icon && <Icon size={15} aria-hidden="true" />}
            {action.label}
          </>
        );
        const className = action.primary
          ? primaryClassName || buttonClassName || "button primary"
          : buttonClassName || "button secondary";
        const unavailable = disabled || binding.disabled;
        return binding.href && !unavailable ? (
          <a
            key={id}
            href={binding.href}
            target={binding.target}
            rel={
              binding.target === "_blank" ? "noopener noreferrer" : undefined
            }
            download={binding.download}
            className={className}
            data-paperwork-action={id}
          >
            {content}
          </a>
        ) : (
          <button
            key={id}
            type="button"
            className={className}
            disabled={unavailable}
            onClick={binding.onClick}
            data-paperwork-action={id}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
