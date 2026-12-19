import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

interface ToastBannerProps {
  tone: 'success' | 'error' | 'warning';
  message: string;
  onDismiss?: () => void;
}

export const ToastBanner: React.FC<ToastBannerProps> = ({ tone, message, onDismiss }) => {
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'error' ? AlertCircle : Info;
  return (
    <div className={`feedback-banner feedback-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
        <Icon size={15} aria-hidden="true" />
        <span>{message}</span>
      </span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss message" style={{ opacity: 0.75 }}>
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
