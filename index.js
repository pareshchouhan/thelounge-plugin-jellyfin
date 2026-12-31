"use strict";

const path = require("path");
const { EMPTY, loadConfig } = require("./lib/config");
const { createCommands } = require("./lib/commands");

module.exports = {
	onServerStart(api) {
		const configFile = path.join(api.Config.getPersistentStorageDir(), "jellyfin.json");
		let config = { ...EMPTY };

		try {
			config = loadConfig(configFile);
		} catch (error) {
			api.Logger.error(`Could not load ${configFile}: ${error.message}`);
		}

		const commands = createCommands({ config, configFile, logger: api.Logger });

		for (const [name, command] of Object.entries(commands)) {
			api.Commands.add(name, command);
		}
	},
};
