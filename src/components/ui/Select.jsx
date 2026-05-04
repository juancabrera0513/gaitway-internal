function Select({ label, id, children, className = "", ...props }) {
  return (
    <label className={`field ${className}`} htmlFor={id}>
      {label && <span className="field__label">{label}</span>}
      <select id={id} className="input" {...props}>
        {children}
      </select>
    </label>
  );
}

export default Select;