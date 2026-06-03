'use strict';

const DEFAULT_TIMEOUT_MS = 10_000;

export interface BCStatus {
  power: number;
  measuredPowerSource: string;
  heatingPercentage: number;
  temperature: number;
  total: number;
  rssi: number;
}

export interface BCSystem {
  firmwareVersion: string;
  ip: string;
  wifiStrength: number;
  uptimeSeconds: number;
  [key: string]: unknown;
}

export interface BCControlResult {
  heatingPercentage: number;
  wattageControlEnabled: boolean;
  estimatedHeatingWattsFromPercent: number;
}

class BCClient {
  private baseUrl: string;

  constructor({ address }: { address: string }) {
    this.baseUrl = `http://${address}`;
  }

  private async _get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`GET ${path} failed with status ${res.status}`);
    return res.json() as Promise<T>;
  }

  private async _post<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`POST ${path} failed with status ${res.status}`);
    return (res.json() as Promise<T>).catch(() => ({}) as T);
  }

  /** GET /api/status */
  async getStatus(): Promise<BCStatus> {
    return this._get<BCStatus>('/api/status');
  }

  /** GET /api/system */
  async getSystem(): Promise<BCSystem> {
    const data = await this._get<{ system?: BCSystem } & BCSystem>('/api/system');
    return (data.system ?? data) as BCSystem;
  }

  /** POST /api/control { percentage: 0-100 } */
  async setHeatingPercentage(percentage: number): Promise<BCControlResult> {
    const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
    return this._post<BCControlResult>('/api/control', { percentage: clamped });
  }

  /** POST /api/control { watts: 0-3500 } */
  async setHeatingWatts(watts: number): Promise<BCControlResult> {
    const w = Math.max(0, Math.round(watts));
    return this._post<BCControlResult>('/api/control', { watts: w });
  }

  /** GET /api/reboot */
  async reboot(): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/reboot`, {
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Reboot failed with status ${res.status}`);
  }

  /** POST /api/calibration/run */
  async startCalibration(): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}/api/calibration/run`, {
      method: 'POST',
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (res.status === 409) throw new Error('Calibration already running');
    if (!res.ok) throw new Error(`Calibration start failed with status ${res.status}`);
    return res.json();
  }

  /** POST /api/calibration/stop – 404 is acceptable (not running) */
  async stopCalibration(): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/calibration/stop`, {
      method: 'POST',
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Calibration stop failed with status ${res.status}`);
    }
  }

  /** Returns true when the device responds to /api/status. */
  async testConnection(): Promise<boolean> {
    try {
      await this.getStatus();
      return true;
    } catch {
      return false;
    }
  }
}

export default BCClient;
