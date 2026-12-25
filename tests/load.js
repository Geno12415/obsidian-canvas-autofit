'use strict';
const Module = require('module');
const path = require('path');
const original = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'obsidian') return require(path.join(__dirname, 'obsidian-stub.js'));
  return original.apply(this, arguments);
};
const plugin = require(path.join(__dirname, '..', 'main.js'));
module.exports = plugin.__test;
