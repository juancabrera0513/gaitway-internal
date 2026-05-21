function Select({
  id,
  label,
  className = "",
  selectClassName = "",
  children,
  ...props
}) {
  return (
    <label className={`field ${className}`.trim()} htmlFor={id}>
      {label && <span className="field__label">{label}</span>}

      <select
        id={id}
        className={`input ${selectClassName}`.trim()}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

export default Select;