'use strict';

const Homey = require('homey');

class OctavioApp extends Homey.App {
  async onInit() {
    this.log('Octavio app started');
  }
}

module.exports = OctavioApp;
