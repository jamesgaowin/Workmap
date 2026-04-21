import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'err' | 'ok'; text: string } | null>(null);

  const onSubmit = async () => {
    setMessage(null);
    if (password.length < 8 || password.length > 16) {
      setMessage({ type: 'err', text: 'Password must be 8–16 characters.' });
      return;
    }
    if (password !== password2) {
      setMessage({ type: 'err', text: 'Passwords do not match.' });
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) {
      setMessage({ type: 'err', text: error.message });
      return;
    }
    setMessage({ type: 'ok', text: 'Password updated. You can continue to the app.' });
    setTimeout(() => navigate('/app/todo', { replace: true }), 1200);
  };

  return (
    <div className="min-h-screen bg-neutral-100 px-4 py-16">
      <div className="mx-auto max-w-[380px] rounded-xl bg-white p-8 shadow-card">
        <h1 className="mb-6 text-2xl font-medium text-black">Set new password</h1>
        {message && (
          <p className={`mb-4 text-sm ${message.type === 'err' ? 'text-red-600' : 'text-green-700'}`}>
            {message.text}
          </p>
        )}
        <label className="mb-4 block">
          <span className="sr-only">New password</span>
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={16}
            placeholder="New password (8–16 characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-[42px] w-full rounded border border-neutral-300 px-3 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
          />
        </label>
        <label className="mb-6 block">
          <span className="sr-only">Confirm password</span>
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={16}
            placeholder="Confirm password"
            value={password2}
            onChange={(e) => setPassword2(e.target.value)}
            className="h-[42px] w-full rounded border border-neutral-300 px-3 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
          />
        </label>
        <button
          type="button"
          disabled={loading}
          onClick={onSubmit}
          className="h-[42px] w-full rounded bg-brand text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50"
        >
          {loading ? 'Saving…' : 'Update password'}
        </button>
        <Link to="/signin" className="mt-4 block text-center text-sm text-brand hover:underline">
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
