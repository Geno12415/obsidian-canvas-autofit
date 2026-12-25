'use strict';
class Plugin { constructor(app, manifest) { this.app = app; this.manifest = manifest; } addCommand() {} addSettingTab() {} registerEvent() {} async loadData() { return {}; } async saveData() {} }
class PluginSettingTab { constructor(app, plugin) { this.app = app; this.plugin = plugin; } }
class Setting { constructor() {} setName() { return this; } setDesc() { return this; } addToggle() { return this; } addText() { return this; } }
module.exports = { Plugin, PluginSettingTab, Setting };
