export enum ProviderStatus {
  IDLE = 'IDLE',
  RUNNING = 'RUNNING',
  PAUSED = 'PAUSED',
  DEPLETED = 'DEPLETED',
}

export interface SessionLogEntry {
  timestamp: string;
  duration: string;
  cost: number;
  remaining: number;
}

export interface ProviderState {
  id: string;
  name: string;
  instanceARate: number;
  instanceBRate: number;
  totalCredit: number;
  remainingCredit: number;
  status: ProviderStatus;
  sessionStartTime: number | null;
  sessionElapsedTime: number; // in seconds
  logs: SessionLogEntry[];
}
