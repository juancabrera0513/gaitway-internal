function Input({ label, id, className = "", ...props }) {
  return (
    <label className={`field ${className}`} htmlFor={id}>
      {label && <span className="field__label">{label}</span>}
      <input id={id} className="input" {...props} />
    </label>
  );
}

export default Input;