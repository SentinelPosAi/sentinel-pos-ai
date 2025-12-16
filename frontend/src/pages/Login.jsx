import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useToasts } from '../notifications.jsx';
import { Spinner } from '../components/Layout.jsx';
import { getErrorMessage } from '../api.js';
import MarketingNav from '../components/MarketingNav.jsx';

export default function Login() {
  const { login } = useAuth();
  const { addToast } = useToasts();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('owner@demomart.test');
  const [password, setPassword] = useState('owner123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email || !password) {
      setError('Email and password are required');
      return;
    }
    setLoading(true);
    try {
      const data = await login(email, password);
      const isAdmin = data?.user?.role === 'super_admin' || data?.user?.isSuperAdmin;
      const redirectTo = isAdmin ? '/admin' : (location.state?.from?.pathname || '/app');
      addToast({ type: 'success', message: 'Logged in successfully' });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      const msg = getErrorMessage(err, 'Login failed. Check your credentials.');
      setError(msg);
      addToast({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="hero">
      <MarketingNav />
      <h1>Welcome back</h1>
      <p>Login to your Sentinel workspace.</p>
      <form onSubmit={handleSubmit} className="stack" style={{ maxWidth: 420, margin: '1rem auto' }}>
        <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Email" required />
        <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Password" required minLength={6} />
        {error && <p className="pill pill-critical">{error}</p>}
        <button className="btn" type="submit" disabled={loading || !email || !password}>
          {loading ? <Spinner /> : 'Login'}
        </button>
      </form>
      <p className="muted">Need an account? <Link to="/signup">Create one</Link></p>
    </div>
  );
}
