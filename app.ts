'use strict';

import Homey from 'homey';

module.exports = class BoilerControllerApp extends Homey.App {
  async onInit() {
    this.log('Boiler Controller app started');
  }
};
