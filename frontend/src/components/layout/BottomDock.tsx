import React from 'react';
import { NavLink } from 'react-router-dom';
import { CalendarHeart, History, Home, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export const BottomDock: React.FC = () => {
  const { user } = useAuth();
  const isOrganizer = user?.role === 'organizer';

  const items = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/guest', label: 'Guest', icon: Users, end: false },
    {
      to: '/organizer',
      label: 'Organizer',
      icon: CalendarHeart,
      ariaLabel: isOrganizer ? 'Organizer tools' : 'Event organizer contact',
      end: false,
    },
    { to: '/history', label: 'History', icon: History, end: false },
  ];

  return (
    <div className="dock-anchor" role="presentation">
      <nav className="dock" aria-label="Primary navigation">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              aria-label={item.ariaLabel ?? item.label}
              className={({ isActive }) =>
                `dock-item${isActive ? ' dock-item-active' : ''}`
              }
            >
              <Icon size={18} className="dock-icon" aria-hidden="true" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
};
