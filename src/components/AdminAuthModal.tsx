import React, { useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import type { AuthStatus } from '../shared/types';
import { api } from '../lib/api';

interface AdminAuthModalProps {
  isOpen: boolean;
  authStatus: AuthStatus;
  onClose: () => void;
  onAuthenticated: (token: string, username: string) => void;
}

export function AdminAuthModal({
  isOpen,
  authStatus,
  onClose,
  onAuthenticated,
}: AdminAuthModalProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const isSetup = authStatus.setupRequired;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetup) {
      if (password.length < 8) {
        setError('Administrator password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = isSetup
        ? await api.setupAdmin(password)
        : await api.loginAdmin(password);
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(res.token, res.username);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-auth-title"
    >
      <div className="w-full max-w-md rounded-lg border border-[#293d5f] bg-[#0d1626] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#1d2d47] pb-4">
          <div className="flex items-center gap-3">
            {isSetup ? (
              <ShieldCheck className="text-[#38bdf8] shrink-0" size={20} />
            ) : (
              <Lock className="text-[#38bdf8] shrink-0" size={20} />
            )}
            <div>
              <h2 id="admin-auth-title" className="text-base font-semibold text-[#f1f5f9]">
                {isSetup ? 'Set Administrator Password' : 'Administrator Sign In'}
              </h2>
              <p className="mt-0.5 text-xs text-[#8ea0b8]">
                {isSetup
                  ? 'First-run setup to protect thresholds, Firebase mapping, and alert recipients.'
                  : 'Required to modify settings, recipients, and acknowledge alerts.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#8ea0b8] hover:bg-[#172641] hover:text-[#f1f5f9] focus-visible:outline-2 focus-visible:outline-[#38bdf8]"
            aria-label="Close authentication dialog"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="admin-password-input"
              className="block text-xs font-medium text-[#cbd5e1] mb-1.5"
            >
              {isSetup ? 'New Administrator Password (min. 8 characters)' : 'Administrator Password'}
            </label>
            <input
              id="admin-password-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              required
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#38bdf8] focus:outline-none"
              placeholder={isSetup ? 'Create a strong password' : 'Enter password'}
            />
          </div>

          {isSetup && (
            <div>
              <label
                htmlFor="admin-password-confirm"
                className="block text-xs font-medium text-[#cbd5e1] mb-1.5"
              >
                Confirm Administrator Password
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                autoComplete="new-password"
                className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#38bdf8] focus:outline-none"
                placeholder="Re-enter password"
              />
            </div>
          )}

          {isSetup && (
            <p className="text-xs leading-relaxed text-[#8ea0b8]">
              Password is hashed on the server with scrypt. Setting the{' '}
              <span className="font-mono text-[#cbd5e1]">ADMIN_PASSWORD</span> environment
              variable in deployment overrides this local credential.
            </p>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 text-xs text-[#fca5a5]"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#293d5f] bg-transparent px-4 py-2 text-xs font-medium text-[#cbd5e1] hover:bg-[#172641]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-[#0284c7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369a1] disabled:opacity-50"
            >
              {submitting
                ? 'Verifying...'
                : isSetup
                ? 'Save & Sign In'
                : 'Sign In'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
