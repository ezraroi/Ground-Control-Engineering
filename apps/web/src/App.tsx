// apps/web/src/App.tsx
// V2 Ground Control Application

import { useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MissionMapView, SquadConsoleView, FlightDeckView } from '@/views';
import { printBootSequence } from '@/lib/console-boot';

export function App() {
  useEffect(() => { printBootSequence(); }, []);

  return (
    <TooltipProvider delayDuration={200}>
      <Routes>
        <Route path="/" element={<MissionMapView />} />
        <Route path="/service/:serviceId" element={<FlightDeckView />} />
        <Route path="/team/:teamId" element={<SquadConsoleView />} />
      </Routes>
    </TooltipProvider>
  );
}

export default App;
