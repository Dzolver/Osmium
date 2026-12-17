/// <reference types="vite/client" />
import type { OsmiumAPI } from '../shared/ipc';

declare global {
  interface Window {
    osmium: OsmiumAPI;
  }
}

export {};
