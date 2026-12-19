import React from 'react';
import { Outlet } from 'react-router-dom';
import { TopBar } from './TopBar';
import { BottomDock } from './BottomDock';
import { InfoAssistantDrawer } from '../assistant/InfoAssistantDrawer';

export const AppShell: React.FC = () => {
  return (
    <div className="app-canvas">
      <TopBar />
      <main className="app-main">
        <div className="container">
          <Outlet />
        </div>
      </main>
      <BottomDock />
      <InfoAssistantDrawer />
    </div>
  );
};
