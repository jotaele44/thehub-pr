import React from 'react';
import GaugePanel from './GaugePanel';
import SeismicPanel from './SeismicPanel';
import WeatherPanel from './WeatherPanel';

// Phase 7 (AguaYLuz): public observation of the world around the utilities AguaYLuz watches, each kind read in this browser from the agency that
// publishes it. Every number says what it is, how it was asked and when; a read that fails shows no number, because a failed read is not zero.
export default function EnvironmentWorkspace() {
  return (
    <section data-environment className="space-y-6" aria-labelledby="environment-heading">
      <div className="space-y-1">
        <h2 id="environment-heading" className="text-xl font-semibold">Environment</h2>
        <p className="text-sm text-muted-foreground">
          Observations of the world around the utilities AguaYLuz watches, read in this browser from the agency that publishes them. Nothing here is stored, and nothing
          here says what caused anything.
        </p>
      </div>
      <WeatherPanel />
      <SeismicPanel />
      <GaugePanel />
    </section>
  );
}
