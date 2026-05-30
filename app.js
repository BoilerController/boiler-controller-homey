'use strict';

const Homey = require('homey');

class BoilerControllerApp extends Homey.App {
  async onInit() {
    this.log('Boiler Controller app started');
  }
}

module.exports = BoilerControllerApp;
