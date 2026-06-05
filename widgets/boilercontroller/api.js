'use strict';

module.exports = {
  async getStatus({ homey, query }) {
    const { deviceId } = query;
    if (!deviceId) throw new Error('Missing deviceId');

    const driver = homey.drivers.getDriver('boiler_controller');
    const devices = driver.getDevices();
    const device = devices.find((d) => d.getData().id === deviceId);
    if (!device) throw new Error('Device not found');

    return {
      temperature: device.getCapabilityValue('measure_temperature'),
      power: device.getCapabilityValue('measure_power'),
      heatingWatts: device.getCapabilityValue('heating_watts'),
      controlMode: device.getCapabilityValue('control_mode'),
      powerHistory: device.getPowerHistory(),
    };
  },
};
