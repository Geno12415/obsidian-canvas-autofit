'use strict';
class Plugin { constructor(app, manifest) { this.app = app; this.manifest = manifest; } addCommand() {} addSettingTab() {} registerEvent() {} async loadData() { return {}; } async saveData() {} }
class PluginSettingTab { constructor(app, plugin) { this.app = app; this.plugin = plugin; } }
class Setting { constructor() {} setName() { return this; } setDesc() { return this; } addToggle() { return this; } addText() { return this; } }
class Modal { constructor(app) { this.app = app; } open() {} close() {} }
class Notice { constructor(message) { this.message = message; } }
class Component { load() {} unload() {} }
const MarkdownRenderer = { render: async () => {} };
const Platform = { isMobile: false, isDesktop: true };
module.exports = { Plugin, PluginSettingTab, Setting, Modal, Notice, Component, MarkdownRenderer, Platform };
