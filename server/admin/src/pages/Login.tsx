import { useState, type FormEvent } from 'react';

import { signIn } from '../api';
import { Logo } from '../components/Logo';
import { message } from '../hooks';

export function Login({ onSignedIn, initialError }: { onSignedIn: () => void; initialError: string | null }) {
  const [value, setValue] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (await signIn(value.trim(), code.replace(/\s/g, ''))) {
        onSignedIn();
      } else {
        setCode('');
        setError(
          "That didn't work. The token must match ADMIN_TOKEN, and the code must be the current one from your authenticator app (if ADMIN_TOTP_SECRET is set).",
        );
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="login card" onSubmit={submit}>
        <div className="login-brand">
          <Logo size={52} />
          <div>
            <h1>Eyes Peeled</h1>
            <span className="muted">Admin panel</span>
          </div>
        </div>
        <label>
          Admin token
          <input type="password" autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <label>
          Authenticator code
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy || !value.trim()}>
          {busy ? 'Checking…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
