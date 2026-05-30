'use strict';

const Homey = require('homey');
const BCClient = require('../../lib/BCClient');

class BoilerControllerDriver extends Homey.Driver {
  async onInit() {
    this.log('BoilerControllerDriver initialised');
    this._registerFlowCards();
  }

  // ── Flow cards ─────────────────────────────────────────────────────────────

  _registerFlowCards() {
    this.homey.flow
      .getActionCard('set_heating_watts')
      .registerRunListener(async ({ device, watts }) => {
        await device.cmdSetHeatingWatts(watts);
      });
  }

  // ── Pairing ────────────────────────────────────────────────────────────────

  async onPair(session) {
    let pairingAddress = null;

    /**
     * Called from pair/start.html when the user clicks "Connect".
     * Validates the address and stores it for the list_devices step.
     */
    session.setHandler('validateAddress', async (address) => {
      const normalised = this._normaliseAddress(address);
      if (!normalised) throw new Error(this.homey.__('pair.error.invalid_address'));

      const client = new BCClient({ address: normalised });
      const ok = await client.testConnection();
      if (!ok) throw new Error(this.homey.__('pair.error.cannot_connect'));

      pairingAddress = normalised;
    });

    /**
     * Called by the list_devices template to get the device list.
     */
    session.setHandler('list_devices', async () => {
      if (!pairingAddress) return [];

      const client = new BCClient({ address: pairingAddress });
      let deviceName = `Boiler Controller (${pairingAddress})`;

      try {
        const system = await client.getSystem();
        if (system?.ip) deviceName = `Boiler Controller (${system.ip})`;
      } catch {
        // non-fatal – keep generic name
      }

      return [
        {
          name: deviceName,
          // data.id must be stable across reboots; use the address the user
          // entered (ideally a hostname like pb-bc-1234.local).
          data: { id: pairingAddress },
          store: { address: pairingAddress },
          settings: {
            address: pairingAddress,
            poll_interval: 10,
          },
        },
      ];
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  _normaliseAddress(raw) {
    if (!raw || typeof raw !== 'string') return null;
    // Strip protocol prefix so the user can paste a full URL if they like
    return raw.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '') || null;
  }
}

module.exports = BoilerControllerDriver;
