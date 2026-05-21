function Input({
  id,
  label,
  type = "text",
  className = "",
  inputClassName = "",
  ...props
}) {
  return (
    <label className={`field ${className}`.trim()} htmlFor={id}>
      {label && <span className="field__label">{label}</span>}

      <input
        id={id}
        type={type}
        className={`input ${inputClassName}`.trim()}
        {...props}
      />
    </label>
  );
}

export default Input;