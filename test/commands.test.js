"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const plugin = require("..");
const { createCommands } = require("../lib/commands");

const TICKS = 10_000_000;

const episode = {
	Type: "Episode",
	SeriesName: "Some Show",
	Name: "Pilot",
	ParentIndexNumber: 1,
	IndexNumber: 2,
	RunTimeTicks: 3600 * TICKS,
};

function session(overrides = {}) {
	return {
		UserName: "alice",
		NowPlayingItem: episode,
		PlayState: { PositionTicks: 65 * TICKS, IsPaused: false },
		...overrides,
	};
}

// Routes map a URL path to a JSON body, or to a number for an HTTP error
function setup(t, routes = {}, overrides = {}) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jellyfin-test-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

	const requests = [];
	const sent = [];
	const ran = [];
	const config = { url: "http://jf:8096", apiKey: "secret-key", username: "alice", ...overrides };
	const configFile = path.join(dir, "jellyfin.json");

	const commands = createCommands({
		config,
		configFile,
		logger: { error() {} },
		async fetchImpl(url, options) {
			const parsed = new URL(url);
			requests.push({ url: parsed, headers: options.headers });
			const body = routes[parsed.pathname] ?? 404;
			const status = typeof body === "number" ? body : 200;

			return { ok: status === 200, status, json: async () => body };
		},
	});

	const client = {
		sendMessage: (text) => sent.push(text),
		runAsUser: (text, id) => ran.push({ text, id }),
	};

	const run = (line, chan = { id: 7, type: "channel" }) => {
		const [name, ...args] = line.split(" ");

		return commands[name].input(client, { chan }, name, args);
	};

	return { run, sent, ran, requests, config, configFile };
}

test("registers the commands with The Lounge", (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jellyfin-test-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	const names = [];

	plugin.onServerStart({
		Config: { getPersistentStorageDir: () => dir },
		Commands: { add: (name) => names.push(name) },
		Logger: { error() {} },
	});

	assert.deepStrictEqual(names.sort(), ["jellyfin", "jellyfin-config", "np"]);
});

test("/np announces the episode in the channel", async (t) => {
	const { run, ran, requests } = setup(t, { "/Sessions": [session()] });

	await run("np");

	assert.deepStrictEqual(ran, [
		{ text: "/me is watching \x02Some Show\x02 - S01E02 - Pilot [1:05 / 1:00:00]", id: 7 },
	]);
	assert.strictEqual(requests[0].headers.Authorization, 'MediaBrowser Token="secret-key"');
});

test("/np only uses the configured user and prefers unpaused playback", async (t) => {
	const movie = (name) => ({ Type: "Movie", Name: name });
	const { run, ran } = setup(t, {
		"/Sessions": [
			session({ UserName: "bob", NowPlayingItem: movie("Bob's") }),
			session({ NowPlayingItem: movie("Paused"), PlayState: { IsPaused: true } }),
			session({ UserName: "Alice", NowPlayingItem: movie("Active") }),
		],
	});

	await run("np");

	assert.strictEqual(ran[0].text, "/me is watching \x02Active\x02");
});

test("/np stays private when idle or in the lobby", async (t) => {
	const idle = setup(t, { "/Sessions": [{ UserName: "alice" }] });
	await idle.run("np");

	const lobby = setup(t, { "/Sessions": [session()] });
	await lobby.run("np", { id: 1, type: "lobby" });

	assert.deepStrictEqual(idle.sent, ["Nothing is currently playing."]);
	assert.match(lobby.sent[0], /Some Show/);
	assert.strictEqual(idle.ran.length + lobby.ran.length, 0);
});

test("/np strips control characters from media metadata", async (t) => {
	const item = { Type: "Movie", Name: "Bad\r\nQUIT\x0304" };
	const { run, ran } = setup(t, { "/Sessions": [session({ NowPlayingItem: item })] });

	await run("np");

	assert.strictEqual(ran[0].text, "/me is watching \x02Bad QUIT 04\x02");
});

test("reports API errors to the user without the key", async (t) => {
	const { run, sent, ran } = setup(t, { "/Sessions": 401 });

	await run("np");

	assert.deepStrictEqual(sent, ["\x034Jellyfin rejected the API key"]);
	assert.strictEqual(ran.length, 0);
});

test("asks for configuration before calling Jellyfin", async (t) => {
	const { run, sent, requests } = setup(t, {}, { url: "", apiKey: "", username: "" });

	await run("np");
	await run("jellyfin stats");

	assert.match(sent[0], /not configured/);
	assert.strictEqual(requests.length, 0);
});

test("/jellyfin shows help for unknown subcommands", async (t) => {
	const { run, sent } = setup(t);

	await run("jellyfin constructor");

	assert.match(sent[0], /^\/np/);
});

test("/jellyfin latest tv queries the user's latest episodes", async (t) => {
	const { run, sent, requests } = setup(t, {
		"/Users": [{ Id: "u1", Name: "alice" }],
		"/Items/Latest": [{ Type: "Series", Name: "Some Show", UserData: { UnplayedItemCount: 3 } }],
	});

	await run("jellyfin latest tv");

	assert.deepStrictEqual(sent, ["Recently added TV:", "• \x02Some Show\x02 - 3 unwatched"]);
	assert.strictEqual(requests[1].url.searchParams.get("userId"), "u1");
	assert.strictEqual(requests[1].url.searchParams.get("includeItemTypes"), "Episode");
});

test("/jellyfin info prefers an exact title match", async (t) => {
	const { run, sent, requests } = setup(t, {
		"/Users": [{ Id: "u1", Name: "alice" }],
		"/Items": {
			Items: [
				{ Type: "Movie", Name: "Dune Part Two" },
				{ Type: "Series", Name: "Dune", ChildCount: 2, Overview: "x".repeat(500) },
			],
		},
	});

	await run("jellyfin info dune");

	assert.strictEqual(sent[0], "\x02Dune\x02");
	assert.strictEqual(sent[1], "Seasons: 2");
	assert.strictEqual(sent[2].length, 350);
	assert.strictEqual(requests[1].url.searchParams.get("searchTerm"), "dune");
});

test("/jellyfin-config validates, saves privately and masks the key", async (t) => {
	const { run, sent, config, configFile } = setup(
		t,
		{ "/base/Users": [{ Id: "u1", Name: "Alice Smith" }] },
		{ url: "", apiKey: "", username: "" }
	);

	await run("jellyfin-config host:8096/base/ new-secret-key alice smith");
	await run("jellyfin-config");

	const expected = {
		url: "http://host:8096/base",
		apiKey: "new-secret-key",
		username: "Alice Smith",
	};
	assert.deepStrictEqual(config, expected);
	assert.deepStrictEqual(JSON.parse(fs.readFileSync(configFile, "utf-8")), expected);
	assert.strictEqual(fs.statSync(configFile).mode & 0o777, 0o600);
	assert.ok(sent.every((line) => !line.includes("new-secret-key")));
	assert.ok(sent.some((line) => line.includes("****-key")));
});

test("/jellyfin-config keeps the old settings when validation fails", async (t) => {
	const { run, sent, config, configFile } = setup(t, { "/Users": [] });
	const before = { ...config };

	await run("jellyfin-config user nobody");
	await run("jellyfin-config ftp://host key alice");

	assert.deepStrictEqual(config, before);
	assert.strictEqual(fs.existsSync(configFile), false);
	assert.match(sent[0], /not found/);
	assert.match(sent[1], /http or https/);
});
