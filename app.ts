'use strict';

import Homey from 'homey';

module.exports = class BoilerControllerApp extends Homey.App {
  async onInit() {
    this.log('Boiler Controller app started');

    const widget = this.homey.dashboards.getWidget('boilercontroller');
    widget.registerSettingAutocompleteListener('deviceId', async (query: string) => {
      const driver = this.homey.drivers.getDriver('boiler_controller');
      const devices = driver.getDevices();
      return devices
        .filter((d: Homey.Device) => d.getName().toLowerCase().includes(query.toLowerCase()))
        .map((d: Homey.Device) => ({ id: d.getData().id, name: d.getName() }));
    });
  }
};
