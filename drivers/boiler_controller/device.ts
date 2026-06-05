'use strict';

import Homey from 'homey';
import BCClient, { type BCStatus } from '../../lib/BCClient';

const DEFAULT_POLL_INTERVAL_S = 10;
const DEFAULT_AUTO_INTERVAL_S = 10;
const MAX_WATTS = 3500;

module.exports = class BoilerControllerDevice extends Homey.Device {
  private _client: BCClient | null = null;
  private _pollTimer: ReturnType<typeof setInterval> | null = null;
  private _surplusWatts: number = 0;
  private _lastAutoApply: number = 0;
  private _lastAvailableWatts: number | null = null;
  private _powerHistory: number[] = [];
  private static readonly _maxHistoryLength = 30;

  async onInit() {
    this.log('BoilerControllerDevice initialised:', this.getName());

    const address = this._getAddress();
    if (address) {
      this._client = new BCClient({ address });
      this._registerCapabilityListeners();
      await this._startPolling();
    } else {
      this._registerCapabilityListeners();
    }
  }

  // ── Discovery callbacks ──────────────────────────────────────────────────────

  onDiscoveryResult(discoveryResult: Homey.DiscoveryResultMDNSSD): boolean {
    return discoveryResult.id === this.getData().id;
  }

  async onDiscoveryAvailable(discoveryResult: Homey.DiscoveryResultMDNSSD): Promise<void> {
    this.log('onDiscoveryAvailable — address:', discoveryResult.address);
    await this._updateAddress(discoveryResult.address);
    await this._startPolling();
  }

  onDiscoveryAddressChanged(discoveryResult: Homey.DiscoveryResultMDNSSD): void {
    this.log('onDiscoveryAddressChanged — new address:', discoveryResult.address);
    this._updateAddress(discoveryResult.address)
      .then(() => this._startPolling())
      .catch(this.error.bind(this));
  }

  onDiscoveryLastSeenChanged(_discoveryResult: Homey.DiscoveryResultMDNSSD): void {
    this.log('onDiscoveryLastSeenChanged — attempting reconnect');
    this._startPolling().catch(this.error.bind(this));
  }

  // ── Settings ─────────────────────────────────────────────────────────────────

  async onSettings({ newSettings, changedKeys }: { oldSettings: Record<string, unknown>; newSettings: Record<string, unknown>; changedKeys: string[] }) {
    if (changedKeys.includes('address')) {
      await this._updateAddress(newSettings.address as string);
    }
    if (changedKeys.includes('poll_interval') || changedKeys.includes('address')) {
      await this._startPolling();
    }
  }

  async onDeleted() {
    this._stopPolling();
    this.log('BoilerControllerDevice deleted:', this.getName());
  }

  // ── Capability listeners ─────────────────────────────────────────────────────

  _registerCapabilityListeners() {
    this.registerCapabilityListener('heating_watts', async (value: number) => {
      try {
        await this._client!.setHeatingWatts(value);
        await this.setCapabilityValue('control_mode', 'manual').catch(this.error.bind(this));
      } catch (err: unknown) {
        this.error('setHeatingWatts failed:', (err as Error).message);
        throw err;
      }
    });

    this.registerCapabilityListener('control_mode', async (mode: string) => {
      await this.cmdSetControlMode(mode);
    });

    this.registerCapabilityListener('button.reboot', async () => {
      this.log('Rebooting device…');
      try {
        await this._client!.reboot();
      } catch (err: unknown) {
        this.error('Reboot failed:', (err as Error).message);
        throw err;
      }
    });

    this.registerCapabilityListener('button.calibrate', async () => {
      this.log('Starting calibration…');
      try {
        await this._client!.startCalibration();
      } catch (err: unknown) {
        this.error('Start calibration failed:', (err as Error).message);
        throw err;
      }
    });

    this.registerCapabilityListener('button.calibrate_stop', async () => {
      this.log('Stopping calibration…');
      try {
        await this._client!.stopCalibration();
      } catch (err: unknown) {
        this.error('Stop calibration failed:', (err as Error).message);
        throw err;
      }
    });
  }

  // ── Commands ─────────────────────────────────────────────────────────────────

  async cmdSetHeatingWatts(watts: number) {
    this.log(`Setting heating to ${watts} W`);
    try {
      await this._client!.setHeatingWatts(watts);
      await this.setCapabilityValue('heating_watts', watts).catch(this.error.bind(this));
      await this.setCapabilityValue('control_mode', 'manual').catch(this.error.bind(this));
    } catch (err: unknown) {
      this.error('setHeatingWatts failed:', (err as Error).message);
      throw err;
    }
  }

  async cmdSetControlMode(mode: string) {
    this.log(`Setting control mode to: ${mode}`);
    try {
      if (mode === 'off') {
        await this._client!.setHeatingPercentage(0);
        await this.setCapabilityValue('heating_watts', 0).catch(this.error.bind(this));
      } else if (mode === 'on') {
        await this._client!.setHeatingPercentage(100);
      } else if (mode === 'auto') {
        // Apply immediately using the last known surplus
        await this._applyAutoMode();
      }
      // 'manual' → no change sent; heating_watts slider takes over
    } catch (err: unknown) {
      this.error(`setControlMode(${mode}) failed:`, (err as Error).message);
      throw err;
    }
  }

  async cmdUpdateNetPower(watts: number) {
    // Combined meter: positive = consuming, negative = returning to grid.
    // Surplus is the inverse: when the meter is negative we are exporting.
    this._surplusWatts = -watts;
    const mode = this.getCapabilityValue('control_mode') as string;
    if (mode === 'auto') {
      await this._applyAutoMode();
    }
  }

  async cmdUpdateReturnPower(watts: number) {
    // Return-only meter: always positive, directly the surplus available.
    this._surplusWatts = watts;
    const mode = this.getCapabilityValue('control_mode') as string;
    if (mode === 'auto') {
      await this._applyAutoMode();
    }
  }

  // ── Auto mode ────────────────────────────────────────────────────────────────

  async _applyAutoMode() {
    if (!this._client) return;

    const boilerWatts = (this.getCapabilityValue('measure_power') as number) ?? 0;
    const available = Math.max(0, Math.min(MAX_WATTS, Math.round(boilerWatts + this._surplusWatts)));

    if (available === this._lastAvailableWatts) return;

    const nowMs = Date.now();
    const intervalMs = this._getAutoIntervalMs();
    if (nowMs - this._lastAutoApply < intervalMs) return;

    this.log(`Auto mode: boiler=${boilerWatts}W surplus=${this._surplusWatts}W → available=${available}W`);

    try {
      await this._client.setHeatingWatts(available);
      await this.setCapabilityValue('heating_watts', available).catch(this.error.bind(this));
      this._lastAvailableWatts = available;
      this._lastAutoApply = nowMs;
    } catch (err: unknown) {
      this.error('Auto mode setHeatingWatts failed:', (err as Error).message);
    }
  }

  // ── Polling ──────────────────────────────────────────────────────────────────

  async _startPolling() {
    this._stopPolling();
    await this._poll();
    const intervalMs = this._getPollIntervalMs();
    this._pollTimer = setInterval(() => this._poll(), intervalMs);
    this.log(`Polling every ${intervalMs / 1000} s`);
  }

  _stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  async _poll() {
    if (!this._client) return;
    try {
      const status: BCStatus = await this._client.getStatus();
      await this._updateFromStatus(status);
      await this.setAvailable();
    } catch (err: unknown) {
      this.error('Poll failed:', (err as Error).message);
      await this.setUnavailable(this.homey.__('device.unavailable')).catch(() => {});
    }
  }

  async _updateFromStatus(status: BCStatus) {
    if (typeof status.power === 'number') {
      await this.setCapabilityValue('measure_power', status.power).catch(this.error.bind(this));
      this._powerHistory.push(status.power);
      if (this._powerHistory.length > BoilerControllerDevice._maxHistoryLength) {
        this._powerHistory.shift();
      }
    }
    if (typeof status.temperature === 'number') {
      await this.setCapabilityValue('measure_temperature', status.temperature).catch(this.error.bind(this));
    }
    if (typeof status.total === 'number') {
      await this.setCapabilityValue('meter_power', status.total).catch(this.error.bind(this));
    }
    if (typeof status.heatingPercentage === 'number') {
      const pct = status.heatingPercentage;
      const currentMode = this.getCapabilityValue('control_mode') as string;
      // In auto/manual mode the percentage changes dynamically — don't overwrite the mode
      if (currentMode !== 'manual' && currentMode !== 'auto') {
        if (pct === 0) {
          await this.setCapabilityValue('control_mode', 'off').catch(this.error.bind(this));
        } else if (pct === 100) {
          await this.setCapabilityValue('control_mode', 'on').catch(this.error.bind(this));
        }
      }
    }

    this.homey.api.realtime('widget_status', {
      deviceId: this.getData().id,
      temperature: this.getCapabilityValue('measure_temperature'),
      power: this.getCapabilityValue('measure_power'),
      heatingWatts: this.getCapabilityValue('heating_watts'),
      controlMode: this.getCapabilityValue('control_mode'),
    });
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  getPowerHistory(): number[] {
    return [...this._powerHistory];
  }

  async _updateAddress(address: string) {
    this._client = new BCClient({ address });
    await this.setStoreValue('address', address);
    await this.setSettings({ address }).catch(() => {});
  }

  _getAddress(): string {
    return (this.getStoreValue('address') as string) || (this.getSetting('address') as string) || '';
  }

  _getPollIntervalMs(): number {
    const s = this.getSetting('poll_interval') ?? DEFAULT_POLL_INTERVAL_S;
    return Math.max(5, Number(s)) * 1000;
  }

  _getAutoIntervalMs(): number {
    const s = this.getSetting('auto_interval') ?? DEFAULT_AUTO_INTERVAL_S;
    return Math.max(5, Number(s)) * 1000;
  }
};
