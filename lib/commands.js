"use strict";

const { normalizeUrl, saveConfig } = require("./config");
const { createClient } = require("./jellyfin");
const format = require("./format");

const RED = "\x034";
const LIST_LIMIT = 5;

const CONFIG_USAGE = [
	"/jellyfin-config <url> <api-key> <username> - set up the connection",
	"/jellyfin-config user <username> - change the Jellyfin user",
	"/jellyfin-config - show the current settings",
];

const HELP = [
	"/np - tell the channel what you are playing",
	"/jellyfin np - preview your now playing (only visible to you)",
	"/jellyfin sessions - everything playing on the server",
	"/jellyfin latest [movies|tv] - recently added",
	"/jellyfin nextup - next episodes to watch",
	"/jellyfin upcoming - upcoming episodes",
	"/jellyfin search <text> - search movies, shows and episodes",
	"/jellyfin info <title> - details of a movie or show",
	"/jellyfin stats - library totals",
	...CONFIG_USAGE,
];

// Picks the session that is actively playing, then the most recently active one
function currentSession(sessions, username) {
	return sessions
		.filter(
			(s) => s.NowPlayingItem && s.UserName?.toLowerCase() === username.toLowerCase()
		)
		.sort(
			(a, b) =>
				Number(Boolean(a.PlayState?.IsPaused)) - Number(Boolean(b.PlayState?.IsPaused)) ||
				String(b.LastActivityDate).localeCompare(String(a.LastActivityDate))
		)[0];
}

function createCommands({ config, configFile, logger, fetchImpl }) {
	function reply(client, target, lines) {
		for (const line of [].concat(lines)) {
			client.sendMessage(line, target.chan);
		}
	}

	function handle(fn) {
		return {
			async input(client, target, command, args) {
				try {
					await fn(client, target, args.filter(Boolean));
				} catch (error) {
					logger.error(`/${command} failed: ${error.message}`);
					reply(client, target, `${RED}${error.message}`);
				}
			},
			allowDisconnected: true,
		};
	}

	function isConfigured(client, target) {
		if (config.url && config.apiKey && config.username) {
			return true;
		}

		reply(client, target, [`${RED}Jellyfin is not configured yet.`, ...CONFIG_USAGE]);
		return false;
	}

	const api = () => createClient(config, fetchImpl);

	async function nowPlayingText() {
		const found = currentSession(await api().sessions(), config.username);

		return found && format.nowPlaying(found);
	}

	async function np(client, target) {
		if (!isConfigured(client, target)) {
			return;
		}

		const text = await nowPlayingText();

		if (!text) {
			reply(client, target, "Nothing is currently playing.");
		} else if (target.chan.type === "lobby") {
			// Messages cannot be sent to the network lobby
			reply(client, target, text);
		} else {
			client.runAsUser(`/me ${text}`, target.chan.id);
		}
	}

	function list(client, target, heading, items, formatter, empty) {
		if (!items.length) {
			reply(client, target, empty);
			return;
		}

		reply(client, target, [heading, ...items.map((item) => `• ${formatter(item)}`)]);
	}

	async function userId(jellyfin) {
		return (await jellyfin.findUser(config.username)).Id;
	}

	const subcommands = {
		async np(client, target) {
			reply(client, target, (await nowPlayingText()) || "Nothing is currently playing.");
		},

		async sessions(client, target) {
			const playing = (await api().sessions()).filter((s) => s.NowPlayingItem);

			list(client, target, "Now playing:", playing, format.session, "Nothing is currently playing.");
		},

		async latest(client, target, args) {
			const types = { movies: ["Movie"], tv: ["Episode"] };
			const kind = args[0]?.toLowerCase();

			if (kind && !Object.hasOwn(types, kind)) {
				reply(client, target, `${RED}Usage: /jellyfin latest [movies|tv]`);
				return;
			}

			const jellyfin = api();
			const id = await userId(jellyfin);

			for (const type of types[kind] || ["Movie", "Episode"]) {
				const label = type === "Movie" ? "movies" : "TV";
				const items = await jellyfin.latest(id, type, LIST_LIMIT);

				list(client, target, `Recently added ${label}:`, items, format.listItem, `No ${label} found.`);
			}
		},

		async nextup(client, target) {
			const jellyfin = api();
			const items = await jellyfin.nextUp(await userId(jellyfin), LIST_LIMIT);

			list(client, target, "Next up:", items, format.listItem, "Nothing queued up.");
		},

		async upcoming(client, target) {
			const jellyfin = api();
			const items = await jellyfin.upcoming(await userId(jellyfin), LIST_LIMIT);

			list(client, target, "Upcoming episodes:", items, format.upcomingItem, "No upcoming episodes.");
		},

		async search(client, target, args) {
			const term = args.join(" ");

			if (!term) {
				reply(client, target, `${RED}Usage: /jellyfin search <text>`);
				return;
			}

			const jellyfin = api();
			const items = await jellyfin.search(
				await userId(jellyfin),
				term,
				"Movie,Series,Episode",
				LIST_LIMIT
			);

			list(client, target, "Search results:", items, format.listItem, "No results.");
		},

		async info(client, target, args) {
			const term = args.join(" ");

			if (!term) {
				reply(client, target, `${RED}Usage: /jellyfin info <title>`);
				return;
			}

			const jellyfin = api();
			const items = await jellyfin.search(await userId(jellyfin), term, "Movie,Series", 20);
			const item =
				items.find((i) => i.Name.toLowerCase() === term.toLowerCase()) || items[0];

			reply(client, target, item ? format.details(item) : "No results.");
		},

		async stats(client, target) {
			const counts = await api().counts();

			reply(
				client,
				target,
				`Movies: ${counts.MovieCount} | Shows: ${counts.SeriesCount} | ` +
					`Episodes: ${counts.EpisodeCount} | Songs: ${counts.SongCount}`
			);
		},
	};

	async function jellyfinCommand(client, target, args) {
		const name = args[0]?.toLowerCase() || "help";

		if (!Object.hasOwn(subcommands, name)) {
			reply(client, target, HELP);
		} else if (isConfigured(client, target)) {
			await subcommands[name](client, target, args.slice(1));
		}
	}

	async function configure(client, target, args) {
		if (!args.length) {
			const key = config.apiKey ? `****${config.apiKey.slice(-4)}` : "(not set)";

			reply(client, target, [
				`URL: ${config.url || "(not set)"} | API key: ${key} | User: ${config.username || "(not set)"}`,
				...CONFIG_USAGE,
			]);
			return;
		}

		let next;

		if (args[0].toLowerCase() === "user" && args.length > 1) {
			if (!isConfigured(client, target)) {
				return;
			}

			next = { ...config, username: args.slice(1).join(" ") };
		} else if (args.length >= 3) {
			// Usernames may contain spaces
			next = { url: normalizeUrl(args[0]), apiKey: args[1], username: args.slice(2).join(" ") };
		} else {
			reply(client, target, CONFIG_USAGE);
			return;
		}

		// Verifies URL, key and user before anything is saved
		const user = await createClient(next, fetchImpl).findUser(next.username);

		next.username = user.Name;
		saveConfig(configFile, next);
		Object.assign(config, next);
		reply(client, target, `Jellyfin configuration saved for user ${user.Name}.`);
	}

	return {
		np: handle(np),
		jellyfin: handle(jellyfinCommand),
		"jellyfin-config": handle(configure),
	};
}

module.exports = { createCommands, currentSession };
