"use client";

import * as React from "react";

export interface GpsLocationPoint {
  id?: string;
  nama?: string;
  latitude: number;
  longitude: number;
  radius: number;
}

interface LeafletMapProps {
  latitude: number;
  longitude: number;
  radius?: number;
  onMapClick?: (lat: number, lng: number) => void;
  height?: string;
  readonly?: boolean;
  /**
   * Mode A: daftar lokasi GPS aktif dari database. Setiap lokasi
   * ditampilkan sebagai marker + lingkaran dengan radius ASLI dari DB
   * (bukan hardcode). Diterapkan di mode readonly maupun editable.
   */
  locations?: GpsLocationPoint[];
}

function MapClickHandler({
  useMapEvents,
  readonly,
  onMapClick,
  setClickedPosition,
}: {
  useMapEvents: any;
  readonly: boolean;
  onMapClick?: (lat: number, lng: number) => void;
  setClickedPosition: (pos: [number, number]) => void;
}) {
  useMapEvents({
    click(e: any) {
      if (!readonly && onMapClick) {
        onMapClick(e.latlng.lat, e.latlng.lng);
        setClickedPosition([e.latlng.lat, e.latlng.lng]);
      }
    },
  });
  return null;
}

function ChangeView({ center, useMap }: { center: [number, number], useMap: any }) {
  const map = useMap();
  React.useEffect(() => {
    map.setView(center);
  }, [center, map]);
  return null;
}

export function LeafletMap({
  latitude,
  longitude,
  radius = 100,
  onMapClick,
  height = "280px",
  readonly = false,
  locations,
}: LeafletMapProps) {
  const [clickedPosition, setClickedPosition] = React.useState<[number, number] | null>(null);
  const [mapComponents, setMapComponents] = React.useState<any>(null);

  const markerPosition: [number, number] = clickedPosition ?? [latitude, longitude];

  React.useEffect(() => {
    // Dynamic import inside client effect to avoid SSR window error
    Promise.all([
      import("react-leaflet"),
      import("leaflet"),
      import("leaflet/dist/leaflet.css" as any)
    ]).then(([reactLeaflet, leaflet]) => {
      const L = leaflet.default || leaflet;
      
      // Fix for default marker icon in Next.js
      delete (L.Icon.Default as any).prototype._getIconUrl;
      L.Icon.Default.mergeOptions({
        iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png",
        iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png",
        shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png",
      });

      setMapComponents({
        MapContainer: reactLeaflet.MapContainer,
        TileLayer: reactLeaflet.TileLayer,
        Marker: reactLeaflet.Marker,
        Circle: reactLeaflet.Circle,
        useMapEvents: reactLeaflet.useMapEvents,
        useMap: reactLeaflet.useMap,
      });
    });
  }, []);

  // Render fallback container while loading on server or before client load
  if (!mapComponents) {
    return (
      <div
        style={{ height, width: "100%" }}
        className="relative z-0 isolate overflow-hidden rounded-xl border border-slate-200 bg-slate-100 animate-pulse"
      />
    );
  }

  const { MapContainer, TileLayer, Marker, Circle, useMapEvents, useMap } = mapComponents;
  
  return (
    <div
      style={{ height, width: "100%" }}
      className="relative z-0 isolate overflow-hidden rounded-xl border border-slate-200 shadow-sm"
    >
      <MapContainer
        center={[latitude, longitude]}
        zoom={15}
        style={{ height: "100%", width: "100%" }}
      >
        <ChangeView center={[latitude, longitude]} useMap={useMap} />
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />
        <MapClickHandler
          useMapEvents={useMapEvents}
          readonly={readonly}
          onMapClick={onMapClick}
          setClickedPosition={setClickedPosition}
        />
        {/* Mode A: setiap lokasi GPS aktif ditampilkan dengan radius ASLI dari DB.
            Warna emerald = kandidat lokasi valid; pengguna tidak dianggap
            berada di salah satu lokasi hanya karena muncul di daftar. */}
        {locations && locations.length > 0
          ? locations.map((loc, idx) => (
              <React.Fragment key={loc.id ?? `loc-${idx}`}>
                <Circle
                  center={[loc.latitude, loc.longitude]}
                  radius={loc.radius}
                  color="#059669"
                  fillColor="#059669"
                  fillOpacity={0.08}
                />
                <Marker position={[loc.latitude, loc.longitude]} />
              </React.Fragment>
            ))
          : null}
        <Marker position={markerPosition} draggable={!readonly} />
        {!readonly && (
          <Circle
            center={markerPosition}
            radius={radius}
            color="blue"
            fillColor="blue"
            fillOpacity={0.1}
          />
        )}
      </MapContainer>
    </div>
  );
}
