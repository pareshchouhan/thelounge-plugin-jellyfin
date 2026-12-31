"use strict";

const fs = require("fs");

const EMPTY = { url: "", apiKey: "", username: "" };

function normalizeUrl(input) {
	const value = input.trim();
	const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`);

	if (url.protocol !== "http:" && url.protocol !== "https:") {
		throw new Error("URL must use http or https");
	}

	// Keep the path: Jellyfin may be served under a base URL such as /jellyfin
	return url.origin + url.pathname.replace(/\/+$/, "");
}

function loadConfig(file) {
	try {
		return { ...EMPTY, ...JSON.parse(fs.readFileSync(file, "utf-8")) };
	} catch (error) {
		if (error.code === "ENOENT") {
			return { ...EMPTY };
		}

		throw error;
	}
}

function saveConfig(file, config) {
	fs.writeFileSync(file, JSON.stringify(config, null, 2), { encoding: "utf-8", mode: 0o600 });
	// `mode` only applies to new files
	fs.chmodSync(file, 0o600);
}

module.exports = { EMPTY, normalizeUrl, loadConfig, saveConfig };
