function Button({
  children,
  type = "button",
  variant = "primary",
  className = "",
  disabled = false,
  onClick,
  ...props
}) {
  const variantClass =
    variant === "secondary"
      ? "btn--secondary"
      : variant === "ghost"
      ? "btn--ghost"
      : variant === "danger"
      ? "btn--danger"
      : "btn--primary";

  return (
    <button
      type={type}
      className={`btn ${variantClass} ${className}`.trim()}
      disabled={disabled}
      onClick={onClick}
      {...props}
    >
      {children}
    </button>
  );
}

export default Button;