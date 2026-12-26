# Configuration

Usage Explorer needs no configuration. It finds OpenCode's database the same way OpenCode does.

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
      },
    },
  ],
}
```

- A plain entry, `"opencode-usage-explorer"`, uses all defaults.
- Restart OpenCode after you change an option.
- The OpenCode server reads the options. For a remote machine, set them in that machine's config.
- Usage Explorer has no environment variables of its own.

## Options

| Option           | Value             | Default                           |
| ---------------- | ----------------- | --------------------------------- |
| `database`       | A file path       | The database OpenCode itself uses |
| `fillApiPricing` | `true` or `false` | `false`                           |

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

### `fillApiPricing`

Set `"fillApiPricing": true` to include eligible ChatGPT subscription usage at standard API rates
in the Model view's Cost basis. This is an API-equivalent estimate, not a charge. Recorded costs
remain intact. In Cost mode, Model ranking, shares, hero and footer use recorded cost plus available
estimates; the chart and By agent stay recorded-only. The session Breakdown retains recorded costs.
OpenCode records no OpenAI cache-write tokens, and GPT-5.6 and newer models charge for cache writes,
so these estimates may be low.
The standalone exact report, CLI text and JSON v1 recorded amounts also remain unchanged; any
optional aggregate estimate is separate.

```json
{
  "fillApiPricing": true
}
```

The server discovers exact model IDs from eligible, explicitly zero-cost usage in the requested
scope. Messages without a verifiable subscription route are not estimated. Claude Agent messages
count as unknown because persisted external login metadata does not establish whether the message
used a subscription. Recognized subscription usage with no usable rate is shown as unpriced.

OpenCode records OpenAI Fast mode as a model ID ending in `-fast`, such as `gpt-6-luna-fast`. Such
a message is priced at its base model's rates times the single `priority` (Fast mode) factor that
Models.dev lists for that base model. For `gpt-6-luna` that factor is 2, which matches OpenAI's
published Fast prices. The factor scales every text rate of the base model: input, output, cached
input and cache writes, in both the standard and long-context tiers (above 272,000 input tokens).
The tier is still chosen from the unscaled token count. If Models.dev lists no such factor, the
`-fast` message is shown as unpriced.

The only external pricing request fetches public OpenAI rates from Models.dev. The local broker gets
the requested range and bounded model keys so it can return per-model amounts. Usage content and
credentials are never sent to Models.dev.

Both Model and Agent tables keep Tokens second and Cost last in either unit. Marked Model Cost cells
include a verified estimate. The desktop GUI and server plugin must be updated together because they
share the versioned RPC contract. Standalone exact model×agent aggregates support the visible
cross-filter independently of the bounded chart rows.

## How reads work

- Usage reads go to the database each time you open or change a view. Only public model pricing
  is cached on disk.
- Reads run in a background Worker, so a slow read does not hold up the OpenCode server.
- Every Totals and Sessions read covers at most 30 days. Rolling periods are Last 24 hours, Last 7
  days and Last 30 days. Calendar periods are Today and This week. The arrows step back and forward
  by the period's own length; "Back to now" returns to the current one.
- Session detail covers the whole session, not a time range.
- Only assistant messages count as usage, as in OpenCode's own stats. Compaction messages do not
  count. A fork's copied messages count once. A negative token count counts as zero.

## Supported OpenCode

Usage Explorer supports the latest OpenCode release only, and was tested with OpenCode 2.4.2. When
the database does not match what the plugin reads, the panel shows one message instead of the
data. See "Supported OpenCode" in the README.

## Messages

| Message                                                            | Cause                                                | Fix                                          |
| ------------------------------------------------------------------ | ---------------------------------------------------- | -------------------------------------------- |
| "Invalid Usage Explorer option `<name>`: …"                        | An unknown option name, or a value of the wrong kind | Fix the plugin entry in your OpenCode config |
| "No OpenCode database at `<path>`. Set the `database` option or …" | The database file does not exist yet                 | Start OpenCode once, or set `database`       |
| "This OpenCode version is not supported: `<item>` missing. …"      | OpenCode changed its database                        | Update Usage Explorer or OpenCode            |

An invalid option is reported once, as the message above, for every view. OpenCode keeps running.

## Fixed values

These are not options. They are listed so you know what to expect.

| What                                            | Value                                                             |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| Longest time range of a Totals or Sessions read | 30 days                                                           |
| Refresh while the panel is visible              | Every 60 seconds                                                  |
| Plan limits                                     | Cached for 60 seconds; rechecked every 5 minutes                  |
| Call to another machine                         | Times out after 20 seconds (5 seconds for the first `info` check) |
| Tool calls of recently opened sessions          | Up to 4 session trees, kept for up to 60 seconds                  |
| A pause drawn as idle in a session timeline     | Longer than 20 minutes                                            |
