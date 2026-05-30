'use strict';

const Homey = require('homey');
const BCClient = require('../../lib/BCClient');

const DEFAULT_POLL_INTERVAL_S = 10;

class BoilerControllerDevice extends Homey.Device {
  // ── Lifecycle ──────────────────────────────────────────────────────────────

  async onInit() {
    this.log('BoilerControllerDevice initialised:', this.getName());

    this._client = new BCClient({ address: this._getAddress() });
    this._pollTimer = null;

    this._registerCapabilityListeners();
    await this._startPolling();
  }

  async onSettings({ oldSettings, newSettings, changedKeys }) {
    if (changedKeys.includes('address')) {
      this._client = new BCClient({ address: newSettings.address });
    }
    if (changedKeys.includes('poll_interval') || changedKeys.includes('address')) {
      await this._startPolling();
    }
  }

  async onDeleted() {
    this._stopPolling();
    this.log('BoilerControllerDevice deleted:', this.getName());
  }

  // ── Capability listeners (device → Homey) ──────────────────────────────────

  _registerCapabilityListeners() {
    // Slider: directly set heating percentage on the device
    this.registerCapabilityListener('heating_percentage', async (value) => {
      await this._client.setHeatingPercentage(value);
      // Reflect implied manual mode in the picker
      await this.setCapabilityValue('control_mode', 'manual').catch(this.error);
    });

    // Picker: shortcuts for off / on / manual
    this.registerCapabilityListener('control_mode', async (mode) => {
      await this.cmdSetControlMode(mode);
    });

    // Maintenance buttons
    this.registerCapabilityListener('button.reboot', async () => {
      this.log('Rebooting device…');
      await this._client.reboot();
    });

    this.registerCapabilityListener('button.calibrate', async () => {
      this.log('Starting calibration…');
      await this._client.startCalibration();
    });

    this.registerCapabilityListener('button.calibrate_stop', async () => {
      this.log('Stopping calibration…');
      await this._client.stopCalibration();
    });
  }

  // ── Commands (also called from Flow action cards in driver.js) ─────────────

  /**
   * Set heating power in watts using the device's calibration curve.
   * Called by the `set_heating_watts` Flow action card.
   */
  async cmdSetHeatingWatts(watts) {
    this.log(`Setting heating to ${watts} W`);
    const result = await this._client.setHeatingWatts(watts);
    // Keep capabilities in sync with what the device accepted
    if (typeof result?.heatingPercentage === 'number') {
      await this.setCapabilityValue('heating_percentage', result.heatingPercentage).catch(this.error);
    }
    await this.setCapabilityValue('control_mode', 'manual').catch(this.error);
  }

  /**
   * Apply a control-mode shortcut (off/on/manual).
   * - off    → send 0 % to device
   * - on     → send 100 % to device
   * - manual → no immediate command; user controls via heating_percentage slider
   */
  async cmdSetControlMode(mode) {
    this.log(`Setting control mode to: ${mode}`);
    if (mode === 'off') {
      await this._client.setHeatingPercentage(0);
      await this.setCapabilityValue('heating_percentage', 0).catch(this.error);
    } else if (mode === 'on') {
      await this._client.setHeatingPercentage(100);
      await this.setCapabilityValue('heating_percentage', 100).catch(this.error);
    }
    // 'manual' → no change sent; heating_percentage slider takes over
  }

  // ── Polling ────────────────────────────────────────────────────────────────

  async _startPolling() {
    this._stopPolling();
    // Do one immediate poll, then schedule repeating polls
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
    try {
      const status = await this._client.getStatus();
      await this._updateFromStatus(status);
      await this.setAvailable();
    } catch (err) {
      this.error('Poll failed:', err.message);
      await this.setUnavailable(this.homey.__('device.unavailable')).catch(() => {});
    }
  }

  async _updateFromStatus(status) {
    // System capabilities
    if (typeof status.power === 'number') {
      await this.setCapabilityValue('measure_power', status.power).catch(this.error);
    }
    if (typeof status.temperature === 'number') {
      await this.setCapabilityValue('measure_temperature', status.temperature).catch(this.error);
    }
    if (typeof status.total === 'number') {
      await this.setCapabilityValue('meter_power', status.total).catch(this.error);
    }
    // Custom capabilities – only update heating_percentage when not being set
    // by a listener (race conditions are acceptable here)
    if (typeof status.heatingPercentage === 'number') {
      await this.setCapabilityValue('heating_percentage', status.heatingPercentage).catch(this.error);
      // Infer control_mode from reported percentage
      const pct = status.heatingPercentage;
      const currentMode = this.getCapabilityValue('control_mode');
      // Only auto-adjust mode when it hasn't been explicitly set by the user
      // (i.e. keep 'manual' if that was chosen)
      if (currentMode !== 'manual') {
        if (pct === 0) {
          await this.setCapabilityValue('control_mode', 'off').catch(this.error);
        } else if (pct === 100) {
          await this.setCapabilityValue('control_mode', 'on').catch(this.error);
        } else {
          await this.setCapabilityValue('control_mode', 'manual').catch(this.error);
        }
      }
    }
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  _getAddress() {
    return this.getSetting('address') || this.getStoreValue('address');
  }

  _getPollIntervalMs() {
    const s = this.getSetting('poll_interval') ?? DEFAULT_POLL_INTERVAL_S;
    return Math.max(5, Number(s)) * 1000;
  }
}

module.exports = BoilerControllerDevice;
