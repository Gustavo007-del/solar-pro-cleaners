import { TurboModuleRegistry } from 'react-native';
import type { Energy } from './energy';

export const views = ['Overview', 'Solar', 'Inverter', 'Battery', 'Grid', 'Interior'] as const;
export type CameraView = (typeof views)[number];
export type SceneState = {
  version: 1;
  maintenance?: { due: boolean; recent: boolean; inverter: boolean; completed: string };
  type: 'state';
  active: boolean;
  reduced: boolean;
  rotate: boolean;
  labels: boolean;
  view: CameraView;
  command: number;
  ev: boolean;
  night: boolean;
  flow: Energy['flow'];
  flowExample: 'day' | 'night' | null;
  text: Record<string, [string, string, string?]>;
};

export function loadHomeViewport() {
  // Older native clients can receive this JavaScript before they receive WebView.
  if (!TurboModuleRegistry.get('RNCWebViewModule')) return null;
  const { SmartHomeViewport } = require('./SmartHomeViewport') as typeof import('./SmartHomeViewport');
  return SmartHomeViewport;
}
