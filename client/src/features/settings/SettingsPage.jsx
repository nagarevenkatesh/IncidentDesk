import { useEffect, useState } from 'react';
import { Eye, EyeOff, LockKeyhole, Monitor, Palette, ShieldCheck, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { ThemeOptions } from '../../components/ThemeOptions.jsx';
import { getInitials } from '../../services/userPresentation.js';

const labels = { admin: 'Administrator', technician: 'Technician', reporter: 'Reporter' };
const passwordRequirements = (password) => [
  ['At least 12 characters', password.length >= 12],
  ['One uppercase letter', /[A-Z]/.test(password)],
  ['One lowercase letter', /[a-z]/.test(password)],
  ['One number', /\d/.test(password)],
  ['No more than 72 UTF-8 bytes', new TextEncoder().encode(password).length <= 72],
];
const createdDate = (value) => {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? 'Not available' : new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(date);
};

function PasswordField({ label, value, onChange, autoComplete, fieldId }) {
  const [visible, setVisible] = useState(false);
  const id = `settings-${fieldId}`;
  return <label className="settings-field" htmlFor={id}><span>{label}</span><span className="settings-password-input"><input id={id} type={visible ? 'text' : 'password'} value={value} onChange={(event) => onChange(event.target.value)} autoComplete={autoComplete} required /><button type="button" className="settings-password-toggle" aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} onClick={() => setVisible((current) => !current)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>;
}

export function SettingsPage() {
  const { user, updateProfile, changePassword } = useAuth();
  const { preference, resolvedTheme, setPreference } = useTheme();
  const navigate = useNavigate();
  const [name, setName] = useState(user.name);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordTouched, setPasswordTouched] = useState(false);

  useEffect(() => setName(user.name), [user.id, user.name]);

  async function saveProfile(event) {
    event.preventDefault();
    setProfileError(''); setProfileSuccess('');
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 80) { setProfileError('Name must be between 2 and 80 characters.'); return; }
    if (trimmed === user.name) { setProfileSuccess('Your profile is already up to date.'); return; }
    setProfileBusy(true);
    try { await updateProfile({ name: trimmed }); setProfileSuccess('Your name has been updated.'); }
    catch (error) { setProfileError(error.response?.data?.message || 'Your profile could not be updated. Try again.'); }
    finally { setProfileBusy(false); }
  }

  async function savePassword(event) {
    event.preventDefault();
    setPasswordError(''); setPasswordTouched(true);
    const requirementsValid = passwordRequirements(passwords.newPassword).every(([, passed]) => passed);
    if (!passwords.currentPassword) { setPasswordError('Enter your current password.'); return; }
    if (!requirementsValid) { setPasswordError('Choose a new password that meets every requirement.'); return; }
    if (passwords.newPassword !== passwords.confirmPassword) { setPasswordError('The new password and confirmation do not match.'); return; }
    setPasswordBusy(true);
    try {
      await changePassword({ currentPassword: passwords.currentPassword, newPassword: passwords.newPassword });
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
      navigate('/login', { replace: true, state: { selectedRole: user.role, notice: 'Your password was changed. Sign in again with your new password.' } });
    } catch (error) {
      setPasswordError(error.response?.data?.message || 'Your password could not be changed. Try again.');
    } finally { setPasswordBusy(false); }
  }

  const requirementItems = passwordRequirements(passwords.newPassword);
  return <div className="settings-page">
    <header className="settings-heading"><span className="workspace-eyebrow">ACCOUNT</span><h1>Settings</h1><p>Manage your profile, sign-in security and workspace appearance.</p></header>
    <div className="settings-grid">
      <section className="settings-card settings-profile-card" aria-labelledby="settings-profile-title">
        <header className="settings-card-heading"><span className="settings-section-icon"><UserRound size={18} /></span><div><h2 id="settings-profile-title">Profile</h2><p>Your identity and account details.</p></div></header>
        <div className="settings-identity"><span className="settings-avatar" aria-hidden="true">{getInitials(user.name)}</span><div><strong>{user.name}</strong><span>{labels[user.role] || user.role}</span></div></div>
        <form className="settings-form" onSubmit={saveProfile} noValidate>
          <label className="settings-field" htmlFor="settings-name"><span>Full name</span><input id="settings-name" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" minLength={2} maxLength={80} required /></label>
          <label className="settings-field" htmlFor="settings-email"><span>Email address</span><input id="settings-email" value={user.email} readOnly aria-describedby="settings-email-help" /><small id="settings-email-help">Email changes are managed by your organization.</small></label>
          <div className="settings-readonly-grid"><div><span>Role</span><strong>{labels[user.role] || user.role}</strong></div><div><span>Account status</span><strong className={user.isActive ? 'settings-active' : 'settings-inactive'}>{user.isActive ? 'Active' : 'Inactive'}</strong></div><div><span>Member since</span><strong>{createdDate(user.createdAt)}</strong></div></div>
          {profileError && <p className="settings-feedback settings-feedback-error" role="alert">{profileError}</p>}{profileSuccess && <p className="settings-feedback settings-feedback-success" role="status">{profileSuccess}</p>}
          <button className="primary-action" type="submit" disabled={profileBusy}>{profileBusy ? 'Saving…' : 'Save profile'}</button>
        </form>
      </section>

      <section className="settings-card" aria-labelledby="settings-appearance-title">
        <header className="settings-card-heading"><span className="settings-section-icon"><Palette size={18} /></span><div><h2 id="settings-appearance-title">Appearance</h2><p>Choose how IncidentDesk looks on this device.</p></div></header>
        <ThemeOptions preference={preference} onChange={setPreference} />
        <p className="settings-theme-status" role="status">{preference === 'system' ? `Following system preference · ${resolvedTheme === 'dark' ? 'Dark' : 'Light'} appearance active` : `${labelsTheme(preference)} appearance active`}</p>
        <div className="settings-info"><Monitor size={16} /><p>Your appearance preference is stored only in this browser and syncs with the quick control in the workspace header.</p></div>
      </section>

      <section className="settings-card settings-security-card" aria-labelledby="settings-security-title">
        <header className="settings-card-heading"><span className="settings-section-icon"><LockKeyhole size={18} /></span><div><h2 id="settings-security-title">Security</h2><p>Change your password. Other active sessions will be signed out.</p></div><ShieldCheck className="settings-secure-mark" size={18} aria-hidden="true" /></header>
        <form className="settings-form" onSubmit={savePassword} noValidate>
          <PasswordField label="Current password" value={passwords.currentPassword} onChange={(value) => setPasswords((current) => ({ ...current, currentPassword: value }))} autoComplete="current-password" fieldId="current-password" />
          <PasswordField label="New password" value={passwords.newPassword} onChange={(value) => setPasswords((current) => ({ ...current, newPassword: value }))} autoComplete="new-password" fieldId="new-password" />
          <PasswordField label="Confirm new password" value={passwords.confirmPassword} onChange={(value) => setPasswords((current) => ({ ...current, confirmPassword: value }))} autoComplete="new-password" fieldId="confirm-password" />
          <div className={`settings-password-checks ${passwordTouched ? 'settings-password-checks-touched' : ''}`} aria-live="polite">{requirementItems.map(([text, passed]) => <span key={text} className={passed ? 'settings-requirement-passed' : ''}><i aria-hidden="true" />{text}</span>)}</div>
          {passwordError && <p className="settings-feedback settings-feedback-error" role="alert">{passwordError}</p>}
          <button className="primary-action" type="submit" disabled={passwordBusy}>{passwordBusy ? 'Updating password…' : 'Change password'}</button>
        </form>
      </section>
    </div>
  </div>;
}

function labelsTheme(value) {
  return value === 'dark' ? 'Dark' : 'Light';
}
