import { FiAlertCircle, FiCheckCircle, FiInbox, FiLoader, FiMapPin } from "react-icons/fi";

const feedbackIcons = {
  loading: FiLoader,
  empty: FiInbox,
  error: FiAlertCircle,
  warning: FiMapPin,
  success: FiCheckCircle,
};

export default function FeedbackState({
  variant = "empty",
  title,
  message,
  actionLabel,
  onAction,
  compact = false,
  className = "",
}) {
  const Icon = feedbackIcons[variant] || FiInbox;
  const role = variant === "error" ? "alert" : "status";

  return (
    <div className={`ui-feedback ui-feedback--${variant}${compact ? " is-compact" : ""}${className ? ` ${className}` : ""}`} role={role} aria-live={variant === "error" ? "assertive" : "polite"}>
      <span className="ui-feedback__icon" aria-hidden="true"><Icon /></span>
      <div className="ui-feedback__copy">
        {title && <strong>{title}</strong>}
        {message && <p>{message}</p>}
        {variant === "loading" && <span className="visually-hidden">Cargando</span>}
      </div>
      {actionLabel && onAction && <button type="button" className="ui-feedback__action" onClick={onAction}>{actionLabel}</button>}
    </div>
  );
}
