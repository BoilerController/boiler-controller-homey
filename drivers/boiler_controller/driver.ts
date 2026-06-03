'use strict';

import Homey from 'homey';

module.exports = class BoilerControllerDriver extends Homey.Driver {
  async onInit() {
    this.log('BoilerControllerDriver initialised');
    this._registerFlowCards();
  }

  _registerFlowCards() {
    this.homey.flow
      .getActionCard('set_heating_watts')
      .registerRunListener(async ({ device, watts }: { device: any; watts: number }) => {
        await device.cmdSetHeatingWatts(watts);
      });

    this.homey.flow
      .getActionCard('set_control_mode')
      .registerRunListener(async ({ device, mode }: { device: any; mode: string }) => {
        await device.cmdSetControlMode(mode);
      });

    this.homey.flow
      .getActionCard('update_net_power')
      .registerRunListener(async ({ device, watts }: { device: any; watts: number }) => {
        await device.cmdUpdateNetPower(watts);
      });

    this.homey.flow
      .getActionCard('update_return_power')
      .registerRunListener(async ({ device, watts }: { device: any; watts: number }) => {
        await device.cmdUpdateReturnPower(watts);
      });
  }

  async onPairListDevices() {
    const discoveryStrategy = this.getDiscoveryStrategy();
    const discoveryResults = discoveryStrategy.getDiscoveryResults() as {
      [id: string]: Homey.DiscoveryResultMDNSSD;
    };

    this.log('[pair] discovered devices:', Object.keys(discoveryResults));

    return Object.values(discoveryResults).map(result => ({
      name: `Boiler Controller (${result.name})`,
      data: { id: result.id },
      store: { address: result.address },
      settings: {
        address: result.address,
        poll_interval: 10,
      },
    }));
  }
};
