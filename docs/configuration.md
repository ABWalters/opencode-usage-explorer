# Configuration

Usage Explorer needs no configuration. It finds OpenCode's database the same way OpenCode does. It
keeps a small cache of finished days, so long ranges load fast.

## Where options go

Options live in your OpenCode config file (`opencode.jsonc` or `opencode.json`), in the plugin's
entry:

```jsonc
{
  "plugins": [
    {
      "package": "opencode-usage-explorer",
      "options": {
        "database": "~/.local/share/opencode/opencode.db",
        "cache": true,
      },
    },
  ],
}
```

- A plain entry, `"opencode-usage-explorer"`, uses all defaults.
- Restart OpenCode after you change an option.
- The OpenCode server reads the options. For a remote machine, set them in that machine's config.
- These are the only two options. There are no environment variables of our own.

## Options

| Option     | Value                             | Default                           |
| ---------- | --------------------------------- | --------------------------------- |
| `database` | A file path                       | The database OpenCode itself uses |
| `cache`    | `false`, `true`, or a folder path | `true` (the default folder)       |

### `database`

The OpenCode database that Usage Explorer reads. It is opened read-only and never written.

- `~` at the start is your home folder.
- A relative path is relative to OpenCode's data folder.

When `database` is not set, Usage Explorer picks the same file as OpenCode:

1. The `OPENCODE_DB` environment variable of the OpenCode server, if set.
2. Otherwise `opencode.db` for the `latest`, `dev`, `beta`, `next` and `prod` channels, or when
   `OPENCODE_DISABLE_CHANNEL_DB` is `1` or `true`. Other channels, such as a build from source, use
   `opencode-<channel>.db`.
3. The file is in OpenCode's data folder: `$XDG_DATA_HOME/opencode`, which is normally
   `~/.local/share/opencode`.

To see the file OpenCode uses, run `opencode debug paths` and look at `db`.

### `cache`

Usage Explorer saves the usage of each finished day in a small file. Long ranges, such as the
heatmap, then load in milliseconds instead of seconds.

- `true` or not set: use the default folder.
- A folder path: keep the cache there. `~` is your home folder. A relative path is relative to
  `$XDG_CACHE_HOME` (normally `~/.cache`).
- `false`: turn the cache off. Every view reads the database directly and nothing is written to
  disk. Short ranges are as fast as before. The heatmap and long ranges take seconds, more on a
  slow disk.

How the cache works:

- **Where:** `$XDG_CACHE_HOME/opencode/usage-explorer/v1/<id>/`, normally
  `~/.cache/opencode/usage-explorer/v1/<id>/`. `<id>` is a short hash of the database path, so
  each database has its own folder. Each file is `<YYYY-MM-DD>.json`.
- **What is stored:** one JSON file per finished UTC day. Each file holds totals per 15 minutes,
  session and model: token counts, cost, message counts and times. It holds no message text, no
  session titles, and no tool input or output.
- **Fresh data:** the current day and the two days before it are always read from the database,
  never from the cache. Before a cached day is used, its message count and times are checked
  against the database. If they differ, the day is read again.
- **Reset:** delete the folder. It is safe at any time, even while OpenCode runs. Deleted days are
  read again when needed.
- **What it can miss:** an edit that changes a message's tokens without changing its count or
  times. To force fresh numbers, delete the folder or set `cache` to `false`.

## Supported OpenCode

Usage Explorer supports the latest OpenCode release only, and was tested with OpenCode 2.4.2. When
the database does not match what the plugin reads, the panel shows one message instead of the
data. See "Supported OpenCode" in the README.

## Messages

| Message                                                             | Cause                                                | Fix                                          |
| ------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------- |
| "Invalid Usage Explorer option `<name>`: …"                         | An unknown option name, or a value of the wrong kind | Fix the plugin entry in your OpenCode config |
| "No OpenCode database at `<path>`. Set the `database` option or …"  | The database file does not exist yet                 | Start OpenCode once, or set `database`       |
| "This OpenCode version is not supported: `<item>` missing. …"       | OpenCode changed its database                        | Update Usage Explorer or OpenCode            |
| "Reading usage history for the first time: `<n>` of `<total>` days" | The first fill of the cache is still running         | Wait. The next refresh or Retry asks again   |

An invalid option is reported once, as the message above, for every view. OpenCode keeps running.

## Fixed values

These are not options. They are listed so you know what to expect.

| What                                          | Value                                                             |
| --------------------------------------------- | ----------------------------------------------------------------- |
| How far back the heatmap and days ribbon look | 400 days                                                          |
| Refresh while the panel is visible            | Every 60 seconds                                                  |
| Plan limits                                   | Cached for 60 seconds; rechecked every 5 minutes                  |
| Call to another machine                       | Times out after 20 seconds (5 seconds for the first `info` check) |
| Tool calls of recently opened sessions        | Up to 4 session trees, kept for up to 60 seconds                  |
| A pause drawn as idle in a session timeline   | Longer than 20 minutes                                            |
