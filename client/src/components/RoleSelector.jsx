const roles = [
  { value: 'reporter', label: 'Reporter' },
  { value: 'technician', label: 'Technician' },
  { value: 'admin', label: 'Administrator' },
];

export function RoleSelector({ value, onChange, id = 'account-role', showHint = true }) {
  return <fieldset className="auth-role-selector auth-role-selector-compact">
    <legend>Workspace role</legend>
    <div className="auth-role-segments" role="radiogroup" aria-label="Workspace role">
      {roles.map(({ value: role, label }) => <label className={`auth-role-segment ${value === role ? 'auth-role-segment-selected' : ''}`} key={role}>
        <input type="radio" name={id} value={role} checked={value === role} onChange={() => onChange(role)} />
        <span>{label}</span>
      </label>)}
    </div>
    <label className="auth-role-dropdown"><span className="sr-only">Workspace role</span><select name={`${id}-compact`} value={value} onChange={(event) => onChange(event.target.value)}>{roles.map(({ value: role, label }) => <option key={role} value={role}>{label}</option>)}</select></label>
    {showHint && <p className="auth-role-hint">Choose your workspace view. Permissions are based on your account.</p>}
  </fieldset>;
}
