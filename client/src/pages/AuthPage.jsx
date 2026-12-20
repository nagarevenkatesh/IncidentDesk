import { useState } from 'react';
import { Check, Eye, EyeOff, ArrowLeft, ArrowRight, Command, LoaderCircle, X } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { RoleSelector } from '../components/RoleSelector.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const roles = ['reporter', 'technician', 'admin'];
const roleLabel = (role) => ({ reporter: 'Reporter', technician: 'Technician', admin: 'Administrator' }[role] || 'Reporter');

function passwordChecks(password) {
  return [
    ['At least 12 characters', password.length >= 12],
    ['One uppercase letter', /[A-Z]/.test(password)],
    ['One lowercase letter', /[a-z]/.test(password)],
    ['One number', /\d/.test(password)],
  ];
}

export function AuthPage({ mode }) {
  const isLogin = mode === 'login';
  const { user, loading: restoring, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const hintedRole = location.state?.selectedRole;
  const [selectedRole, setSelectedRole] = useState(roles.includes(hintedRole) ? hintedRole : 'reporter');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const passwordBytes = new TextEncoder().encode(password).length;

  if (restoring) return <div className="route-loading" role="status">Checking your session…</div>;
  if (user) return <Navigate to="/workspace" replace />;

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid work email address.');
      return;
    }
    if (!isLogin && name.trim().length < 2) {
      setError('Enter your name using at least 2 characters.');
      return;
    }
    if (isLogin && !password) {
      setError('Enter your password to continue.');
      return;
    }
    if (!isLogin && passwordChecks(password).some(([, valid]) => !valid)) {
      setError(passwordBytes > 72 ? 'Your password is too long. Please use a shorter password.' : 'Choose a password that meets each requirement.');
      return;
    }
    if (!isLogin && passwordBytes > 72) {
      setError('Your password is too long. Please use a shorter password.');
      return;
    }
    if (!isLogin && password !== passwordConfirm) {
      setError('Your passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const authenticatedUser = isLogin
        ? await login({ email: email.trim(), password })
        : selectedRole === 'reporter'
          ? await register({ name: name.trim(), email: email.trim(), password })
          : null;
      if (!authenticatedUser) return;

      const destination = location.state?.from?.pathname || '/workspace';
      const roleMismatch = isLogin && authenticatedUser.role !== selectedRole;
      navigate(roleMismatch ? '/workspace' : destination, {
        replace: true,
        state: roleMismatch ? { roleNotice: `This account is registered as ${roleLabel(authenticatedUser.role)}. You are signed in with its existing permissions.` } : undefined,
      });
    } catch (requestError) {
      const status = requestError.response?.status;
      const message = requestError.response?.data?.message;
      setError(status === 429 ? 'Too many attempts. Wait a few minutes and try again.' : message || 'We could not reach the service. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const restrictedRegistration = !isLogin && selectedRole !== 'reporter';
  const hasConfirmation = passwordConfirm.length > 0;
  const confirmationMatches = hasConfirmation && password === passwordConfirm;
  return <section className="auth-layout section-wrap">
    <div className="auth-aside">
      <Link className="auth-brand" to="/" aria-label="IncidentDesk home"><span className="brand-mark"><Command size={18} /></span><span>incident<span className="brand-light">desk</span></span></Link>
      <span className="section-kicker">INCIDENTDESK / ACCESS</span>
      <h1>{isLogin ? <>A clear view<br />starts here.</> : <>Make room<br />for better<br />incident work.</>}</h1>
      <p>{isLogin ? 'Sign in to continue to your IncidentDesk workspace.' : 'Create an account to get ready for a more organized way to handle IT issues.'}</p>
      <span className="auth-abstract-line" />
    </div>
    <div className="auth-form-panel">
      <Link className="auth-back" to="/"><ArrowLeft size={15} /> Back to overview</Link>
      <div className="auth-card card">
        {isLogin && <span className="section-kicker">WELCOME BACK</span>}
        <h2>{isLogin ? 'Sign in to IncidentDesk' : 'Create your account'}</h2>
        {!restrictedRegistration && <p className="auth-subtitle">{isLogin ? 'Use your work email and password to continue.' : 'Create a Reporter account to get started.'}</p>}
        {location.state?.notice && <p className="auth-notice" role="status">{location.state.notice}</p>}
        <RoleSelector value={selectedRole} onChange={(role) => { setSelectedRole(role); setError(''); }} showHint={isLogin} />

        {restrictedRegistration ? <section className="auth-role-access" aria-live="polite">
          {selectedRole === 'technician' ? <>
            <h3>Technician access</h3>
            <p>Technician access is managed by your organization administrator.</p>
            <div className="auth-role-actions"><Link className="button button-primary" to="/login" state={{ selectedRole: 'technician' }}>Sign in as Technician <ArrowRight size={15} /></Link><button className="button button-outline" type="button" onClick={() => setSelectedRole('reporter')}>Back to Reporter registration</button></div>
          </> : <>
            <h3>Administrator access</h3>
            <p>Administrator accounts are created through authorized provisioning. Public registration is not available.</p>
            <div className="auth-role-actions"><Link className="button button-primary" to="/login" state={{ selectedRole: 'admin' }}>Sign in as Administrator <ArrowRight size={15} /></Link><button className="button button-outline" type="button" onClick={() => setSelectedRole('reporter')}>Back to Reporter registration</button></div>
          </>}
        </section> : <form onSubmit={onSubmit} noValidate>
          {!isLogin && <label className="auth-field"><span>Your name</span><input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={80} placeholder="Full name" /></label>}
          <label className="auth-field"><span>Work email</span><input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} placeholder="you@company.com" /></label>
          <label className="auth-field"><span>Password</span><span className="password-input"><input autoComplete={isLogin ? 'current-password' : 'new-password'} type={visible ? 'text' : 'password'} value={password} onChange={(event) => { setPassword(event.target.value); if (error) setError(''); }} required minLength={isLogin ? 1 : 12} maxLength={128} placeholder={isLogin ? 'Enter your password' : 'Create a password'} /><button type="button" className="password-toggle" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible((shown) => !shown)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
          {!isLogin && <>
            <div className="password-checks" aria-label="Password requirements">{passwordChecks(password).map(([label, valid]) => <span className={password && valid ? 'password-valid' : password ? 'password-unmet' : ''} key={label}><i aria-hidden="true">{password ? (valid ? '✓' : '○') : ''}</i>{label}</span>)}</div>
            {passwordBytes > 72 && <p className="auth-password-warning" role="alert">Your password is too long. Please use a shorter password.</p>}
          </>}
          {!isLogin && <label className="auth-field"><span>Confirm password</span><span className="password-input"><input autoComplete="new-password" type={confirmVisible ? 'text' : 'password'} value={passwordConfirm} onChange={(event) => { setPasswordConfirm(event.target.value); if (error) setError(''); }} required maxLength={128} placeholder="Re-enter your password" /><button type="button" className="password-toggle" aria-label={confirmVisible ? 'Hide password confirmation' : 'Show password confirmation'} onClick={() => setConfirmVisible((shown) => !shown)}>{confirmVisible ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>}
          {!isLogin && hasConfirmation && <p className={`password-match-feedback ${confirmationMatches ? 'password-match-success' : 'password-match-error'}`} role="status" aria-live="polite">{confirmationMatches ? <><Check size={15} aria-hidden="true" /> Passwords match</> : <><X size={15} aria-hidden="true" /> Passwords do not match</>}</p>}
          {error && !(passwordBytes > 72 && !isLogin) && !(hasConfirmation && !confirmationMatches && !isLogin) && <p className="auth-error" role="alert">{error}</p>}
          <button className="button button-primary auth-submit" type="submit" disabled={submitting}>{submitting ? <><LoaderCircle size={16} className="loader-icon" /> {isLogin ? 'Signing in…' : 'Creating account…'}</> : <>{isLogin ? `Sign in as ${roleLabel(selectedRole)}` : 'Create Reporter account'} <ArrowRight size={16} /></>}</button>
        </form>}
        {error && restrictedRegistration && <p className="auth-error" role="alert">{error}</p>}
        {!restrictedRegistration && <p className="auth-switch">{isLogin ? 'New to IncidentDesk?' : 'Already have an account?'} <Link to={isLogin ? '/register' : '/login'}>{isLogin ? 'Create an account' : 'Sign in'}</Link></p>}
      </div>
    </div>
  </section>;
}
