import React, { useState } from 'react';
import { Camera, Loader2, Lock, Save, Trash2 } from 'lucide-react';
import { isRemoteApiMode } from '../config/env';
import { useAuth } from '../context/AuthContext';
import type { ProfileUpdateInput, User } from '../types/domain';
import { ToastBanner } from '../components/ui/ToastBanner';

function toFormInput(user: User): ProfileUpdateInput {
  return {
    fullName: user.fullName,
    username: user.username,
    email: user.email,
    phone: user.phone ?? '',
    photoDataUrl: user.photoDataUrl,
    organization: user.organization ?? '',
    hostRoleTitle: user.hostRoleTitle ?? '',
    hostBio: user.hostBio ?? '',
    familyGroupName: user.familyGroupName ?? '',
    familyMembersNote: user.familyMembersNote ?? '',
    settings: { ...user.settings },
  };
}

export const ProfilePage: React.FC = () => {
  const { user, updateProfile } = useAuth();
  if (!user) return null;
  return <ProfileEditor key={`${user.id}-${user.role}`} user={user} updateProfile={updateProfile} />;
};

const ProfileEditor: React.FC<{
  user: User;
  updateProfile: ReturnType<typeof useAuth>['updateProfile'];
}> = ({ user, updateProfile }) => {
  const [form, setForm] = useState<ProfileUpdateInput>(() => toFormInput(user));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  const isOrganizer = user.role === 'organizer';

  const setField = <K extends keyof ProfileUpdateInput>(key: K, value: ProfileUpdateInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ tone: 'error', message: 'Please choose a valid image file (PNG, JPG, or WebP).' });
      return;
    }
    if (file.size > 1_200_000) {
      setFeedback({ tone: 'error', message: 'Profile photo must be smaller than 1.2 MB for dev preview storage.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setField('photoDataUrl', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setFieldErrors({});
    const res = await updateProfile(form);
    setSaving(false);
    if (!res.ok) {
      if (res.fieldErrors) setFieldErrors(res.fieldErrors);
      setFeedback({ tone: 'error', message: res.error ?? 'Could not save profile.' });
      return;
    }
    setFeedback({
      tone: 'success',
      message: isRemoteApiMode
        ? 'Profile saved to the backend database.'
        : 'Profile updated in local development storage. Changes persist across refreshes.',
    });
  };

  return (
    <div className="anim-page page-stack">
      <header className="page-header">
        <div>
          <h1 className="page-title">Profile</h1>
          <p className="section-subtitle">
            {isOrganizer ? 'Organizer account details and preferences.' : 'Guest account details and household info.'}
          </p>
        </div>
        <button type="submit" form="profile-editor-form" className="btn btn-primary btn-sm" disabled={saving}>
          {saving ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
          {saving ? 'Saving…' : 'Save Changes'}
        </button>
      </header>

      {feedback && (
        <ToastBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <form id="profile-editor-form" onSubmit={handleSubmit} className="grid-asymmetric" noValidate>
        <div className="panel-stack">
          {/* Identity Card */}
          <div className="card anim-card anim-delay-1">
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', marginBottom: 'var(--space-4)', flexWrap: 'wrap' }}>
              {form.photoDataUrl ? (
                <img src={form.photoDataUrl} alt={form.fullName} className="profile-avatar-lg" />
              ) : (
                <div className="profile-avatar-lg" aria-hidden="true">
                  {user.initials}
                </div>
              )}
              <div style={{ flex: 1, minWidth: 180 }}>
                <div className="card-title">{form.fullName || user.fullName}</div>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                  @{form.username || user.username} • {user.role === 'organizer' ? 'Event Host' : 'Invited Guest'}
                </p>
                <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                  <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                    <Camera size={13} aria-hidden="true" />
                    <span>{form.photoDataUrl ? 'Change Photo' : 'Upload Photo'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePhotoSelect}
                      className="sr-only"
                    />
                  </label>
                  {form.photoDataUrl && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-danger-ghost btn-sm"
                      onClick={() => setField('photoDataUrl', undefined)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="prof-fullname" className="field-label">Full Name *</label>
                <input
                  id="prof-fullname"
                  className={`input${fieldErrors.fullName ? ' input-error' : ''}`}
                  value={form.fullName}
                  onChange={(e) => setField('fullName', e.target.value)}
                />
                {fieldErrors.fullName && <span className="field-error">{fieldErrors.fullName}</span>}
              </div>

              <div className="field">
                <label htmlFor="prof-username" className="field-label">Username *</label>
                <input
                  id="prof-username"
                  className={`input${fieldErrors.username ? ' input-error' : ''}`}
                  value={form.username}
                  onChange={(e) => setField('username', e.target.value)}
                />
                {fieldErrors.username && <span className="field-error">{fieldErrors.username}</span>}
              </div>

              <div className="field">
                <label htmlFor="prof-email" className="field-label">Email Address *</label>
                <input
                  id="prof-email"
                  type="email"
                  className={`input${fieldErrors.email ? ' input-error' : ''}`}
                  value={form.email}
                  onChange={(e) => setField('email', e.target.value)}
                />
                {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
              </div>

              <div className="field">
                <label htmlFor="prof-phone" className="field-label">Phone Number</label>
                <input
                  id="prof-phone"
                  type="tel"
                  className={`input${fieldErrors.phone ? ' input-error' : ''}`}
                  placeholder="+91 98XXX XXXXX"
                  value={form.phone}
                  onChange={(e) => setField('phone', e.target.value)}
                />
                {fieldErrors.phone && <span className="field-error">{fieldErrors.phone}</span>}
              </div>
            </div>
          </div>

          {/* Role-specific info */}
          <div className="card anim-card anim-delay-2">
            <h2 className="card-title" style={{ marginBottom: 'var(--space-3)' }}>
              {isOrganizer ? 'Organization & Host Details' : 'Family Information'}
            </h2>

            {isOrganizer ? (
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="prof-org" className="field-label">Organization / Studio</label>
                  <input
                    id="prof-org"
                    className="input"
                    placeholder="e.g. Kapoor Celebrations"
                    value={form.organization ?? ''}
                    onChange={(e) => setField('organization', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="prof-role-title" className="field-label">Host Title</label>
                  <input
                    id="prof-role-title"
                    className="input"
                    placeholder="e.g. Lead Wedding Organizer"
                    value={form.hostRoleTitle ?? ''}
                    onChange={(e) => setField('hostRoleTitle', e.target.value)}
                  />
                </div>
                <div className="field form-col-full">
                  <label htmlFor="prof-bio" className="field-label">About / Host Note</label>
                  <textarea
                    id="prof-bio"
                    className="textarea"
                    placeholder="Short description shared only with authorized team views."
                    value={form.hostBio ?? ''}
                    onChange={(e) => setField('hostBio', e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div className="form-grid">
                <div className="field form-col-full">
                  <label htmlFor="prof-family" className="field-label">Family / Household Name</label>
                  <input
                    id="prof-family"
                    className="input"
                    placeholder="e.g. Sharma Family"
                    value={form.familyGroupName ?? ''}
                    onChange={(e) => setField('familyGroupName', e.target.value)}
                  />
                </div>
                <div className="field form-col-full">
                  <label htmlFor="prof-family-note" className="field-label">Family Notes</label>
                  <textarea
                    id="prof-family-note"
                    className="textarea"
                    placeholder="General household context. Event-specific seating requests are submitted per event in Phase 3."
                    value={form.familyMembersNote ?? ''}
                    onChange={(e) => setField('familyMembersNote', e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right rail: Account settings & save */}
        <div className="panel-stack">
          <div className="card anim-card anim-delay-2">
            <h2 className="card-title" style={{ marginBottom: 'var(--space-3)' }}>
              Account Settings
            </h2>

            <div className="toggle-row">
              <div>
                <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>Email Notifications</div>
                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                  Important event updates &amp; reminders
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Enable email notifications"
                checked={form.settings.emailNotifications}
                onChange={(e) =>
                  setField('settings', { ...form.settings, emailNotifications: e.target.checked })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>Schedule Change Alerts</div>
                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                  Notify when event timings change
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Enable schedule change alerts"
                checked={form.settings.scheduleAlerts}
                onChange={(e) =>
                  setField('settings', { ...form.settings, scheduleAlerts: e.target.checked })
                }
              />
            </div>

            <div className="field" style={{ marginTop: 'var(--space-3)' }}>
              <label htmlFor="prof-lang" className="field-label">Display Locale</label>
              <select
                id="prof-lang"
                className="select"
                value={form.settings.language}
                onChange={(e) =>
                  setField('settings', {
                    ...form.settings,
                    language: e.target.value as 'en-IN' | 'en-US',
                  })
                }
              >
                <option value="en-IN">English (India)</option>
                <option value="en-US">English (US)</option>
              </select>
            </div>
          </div>

          <div className="card card-soft anim-card anim-delay-3">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.4rem' }}>
              <Lock size={15} color="var(--accent-gold)" aria-hidden="true" />
              <h3 className="card-title" style={{ fontSize: '1.1rem' }}>Security &amp; Password</h3>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Role (<strong>{user.role}</strong>) and password credentials are protected server-side
              using salted hashing and signed tokens. Contact your administrator or host for account
              changes.
            </p>
            {user.updatedAt && (
              <p className="subtle-meta" style={{ marginTop: '0.5rem' }}>
                Last updated: {new Date(user.updatedAt).toLocaleString()}
              </p>
            )}
          </div>
        </div>
      </form>

      <p className="dev-footnote">
        {isRemoteApiMode
          ? 'Profiles persist in the backend database (profile photos limited to 60 KB). Passwords are never exposed.'
          : 'Saved in local browser storage only — passwords are never stored here.'}
      </p>
    </div>
  );
};
