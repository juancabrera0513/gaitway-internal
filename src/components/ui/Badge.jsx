function Badge({ children, variant = "default", className = "" }) {
  const variantClass =
    variant === "success"
      ? "badge--success"
      : variant === "warning"
      ? "badge--warning"
      : variant === "danger"
      ? "badge--danger"
      : "badge--default";

  return <span className={`badge ${variantClass} ${className}`.trim()}>{children}</span>;
}

export default Badge;