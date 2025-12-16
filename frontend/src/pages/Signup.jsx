import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useToasts } from '../notifications.jsx';
import { Spinner } from '../components/Layout.jsx';
import { getErrorMessage } from '../api.js';
import MarketingNav from '../components/MarketingNav.jsx';

export default function Signup() {
  const { register } = useAuth();
  const { addToast } = useToasts();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', businessName: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.email || !form.password || !form.name || !form.businessName) {
      setError('All fields are required');
      return;
    }
    if (form.password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    setLoading(true);
    try {
      await register(form);
      addToast({ type: 'success', message: 'Account created' });
      navigate('/app');
    } catch (err) {
      const msg = getErrorMessage(err, 'Could not sign up. Try a different email.');
      setError(msg);
      addToast({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="hero">
      <MarketingNav />
      <h1>Create a business account</h1>
      <p>Spin up a new tenant, invite your team, and start ingesting POS + AI signals.</p>
      <form onSubmit={handleSubmit} className="stack" style={{ maxWidth: 460, margin: '1rem auto' }}>
        <input value={form.businessName} onChange={(e) => handleChange('businessName', e.target.value)} placeholder="Business name" required />
        <div className="form-grid">
          <input value={form.name} onChange={(e) => handleChange('name', e.target.value)} placeholder="Your name" required />
          <input type="email" value={form.email} onChange={(e) => handleChange('email', e.target.value)} placeholder="Work email" required />
        </div>
        <input type="password" value={form.password} onChange={(e) => handleChange('password', e.target.value)} placeholder="Password (min 6 chars)" required minLength={6} />
        {error && <p className="pill pill-critical">{error}</p>}
        <button className="btn" type="submit" disabled={loading || !form.email || !form.password || !form.name || !form.businessName}>
          {loading ? <Spinner /> : 'Create account'}
        </button>
      </form>
      <p className="muted">Already have an account? <Link to="/login">Login</Link></p>
    </div>
  );
}
