// apps/web/src/App.tsx
// V2 Ground Control Application

import { Routes, Route } from 'react-router-dom';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MissionMapView, SquadConsoleView, FlightDeckView } from '@/views';

export function App() {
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
