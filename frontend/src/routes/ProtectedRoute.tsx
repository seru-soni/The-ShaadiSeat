import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isAuthLoading } = useAuth();
  if (isAuthLoading) {
    return (
      <div className="app-canvas" style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>Restoring session…</p>
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/auth" replace />;
  }
  return <>{children}</>;
};
