/// <reference types="vite/client" />
import type { OsmiumAPI } from '../shared/ipc';

declare global {
  interface Window {
    osmium: OsmiumAPI;
    /** The raw preload bridge; use window.osmium (it rebuilds vault snapshots). */
    osmiumBridge: OsmiumAPI;
  }
}

export {};
