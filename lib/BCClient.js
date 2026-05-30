'use strict';

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Lightweight HTTP client for the Boiler Controller firmware API.
 * Uses Node.js built-in fetch (available from Node 22+).
 */
class BCClient {
  /**
   * @param {object} options
   * @param {string} options.address  IP address or hostname (without http prefix).
   */
  constructor({ address }) {
    this.baseUrl = `http://${address}`;
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  async _get(path) {
    const res = await fetch(`${this.baseUrl}${path}`, {
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`GET ${path} failed with status ${res.status}`);
    return res.json();
  }

  async _post(path, body) {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`POST ${path} failed with status ${res.status}`);
    // Calibration-stop returns 404 when not running – caller should handle that
    return res.json().catch(() => ({}));
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  /**
   * GET /api/status
   * Returns { power, measuredPowerSource, heatingPercentage, temperature, total, rssi }
   */
  async getStatus() {
    return this._get('/api/status');
  }

  /**
   * GET /api/system
   * Returns the `system` sub-object: { firmwareVersion, ip, wifiStrength, uptimeSeconds, ... }
   */
  async getSystem() {
    const data = await this._get('/api/system');
    return data.system ?? data;
  }

  /**
   * POST /api/control  { percentage: 0-100 }
   * Returns { heatingPercentage, wattageControlEnabled, estimatedHeatingWattsFromPercent }
   */
  async setHeatingPercentage(percentage) {
    const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
    return this._post('/api/control', { percentage: clamped });
  }

  /**
   * POST /api/control  { watts: 0-3500 }
   * Returns { heatingPercentage, wattageControlEnabled, estimatedHeatingWattsFromPercent }
   */
  async setHeatingWatts(watts) {
    const w = Math.max(0, Math.round(watts));
    return this._post('/api/control', { watts: w });
  }

  /** GET /api/reboot */
  async reboot() {
    const res = await fetch(`${this.baseUrl}/api/reboot`, {
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Reboot failed with status ${res.status}`);
  }

  /** POST /api/calibration/run */
  async startCalibration() {
    const res = await fetch(`${this.baseUrl}/api/calibration/run`, {
      method: 'POST',
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (res.status === 409) throw new Error('Calibration already running');
    if (!res.ok) throw new Error(`Calibration start failed with status ${res.status}`);
    return res.json();
  }

  /** POST /api/calibration/stop – 404 is acceptable (not running) */
  async stopCalibration() {
    const res = await fetch(`${this.baseUrl}/api/calibration/stop`, {
      method: 'POST',
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Calibration stop failed with status ${res.status}`);
    }
  }

  /** Returns true when the device responds to /api/status. */
  async testConnection() {
    try {
      await this.getStatus();
      return true;
    } catch {
      return false;
    }
  }
}

module.exports = BCClient;
