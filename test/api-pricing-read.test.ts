import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import { readApiPricing } from "../src/server/db/api-pricing-read.ts"

const db = new Database(":memory:")
db.exec(`
  CREATE TABLE session_v2 (
    id TEXT PRIMARY KEY, fork_session_id TEXT, time_created INTEGER NOT NULL
  );
  CREATE TABLE session_message (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL,
    time_created INTEGER NOT NULL, data TEXT NOT NULL
  );
  CREATE TABLE credential (
    id TEXT PRIMARY KEY, integration_id TEXT, value TEXT NOT NULL
  );
  INSERT INTO session_v2 VALUES ('root', NULL, 0);
`)
afterEach(() => db.exec("DELETE FROM session_message; DELETE FROM credential;"))

const subscription = (methodID = "chatgpt-browser") =>
  JSON.stringify({ type: "oauth", methodID, access: "secret-must-not-leak" })

function message(
  id: string,
  credentialID: string | undefined,
  extra: Record<string, unknown> = {},
  targetDb = db,
) {
  const data = {
    model: { providerID: "openai", id: "gpt-test" },
    tokens: { input: 1_000_000, output: 0 },
    cost: 0,
    ...(credentialID === undefined ? {} : { credentialID }),
    ...extra,
  }
  targetDb
    .query(
      `INSERT INTO session_message
      (id, session_id, type, time_created, data)
      VALUES (?, 'root', 'assistant', 1000, ?)`,
    )
    .run(id, JSON.stringify(data))
}

describe("API pricing database read", () => {
  test("prices only linked OpenAI subscription usage and folds without exposing row ids", () => {
    db.query("INSERT INTO credential VALUES ('sub', 'openai', ?)").run(subscription())
    db.query("INSERT INTO credential VALUES ('api', 'openai', ?)").run(
      JSON.stringify({ type: "key", key: "secret-api-key" }),
    )
    db.query("INSERT INTO credential VALUES ('other', 'anthropic', ?)").run(subscription())
    db.query("INSERT INTO credential VALUES ('malformed', 'openai', ?)").run("{")
    db.query("INSERT INTO credential VALUES ('empty', 'openai', ?)").run("{}")
    db.query("INSERT INTO credential VALUES ('null', 'openai', ?)").run("null")
    db.query("INSERT INTO credential VALUES ('oauth-no-method', 'openai', ?)").run(
      JSON.stringify({ type: "oauth" }),
    )
    db.query("INSERT INTO credential VALUES ('deleted', 'openai', ?)").run(subscription())
    db.query("DELETE FROM credential WHERE id = 'deleted'").run()

    message("sub-one", "sub", { agent: "build" })
    message("sub-two", "sub", { agent: "build" })
    message("sub-unpriced", "sub", {
      agent: "build",
      tokens: { input: 0, output: 0, cache: { read: 1 } },
    })
    message("api-key", "api")
    message("other-provider", "other")
    message("invalid-credential", "malformed")
    message("missing-credential", "not-linked")
    message("deleted-credential", "deleted")
    message("empty-credential", "empty")
    message("null-credential", "null")
    message("oauth-without-method", "oauth-no-method")
    message("already-costed", "sub", { cost: 0.01 })
    message("different-model", "sub", {
      model: { providerID: "openai", id: "other-model" },
    })
    for (const [index, id] of [undefined, "", 42].entries()) {
      message(`invalid-model-${index}`, "sub", { model: { providerID: "openai", id } })
    }
    db.query(
      `INSERT INTO session_message
        (id, session_id, type, time_created, data)
        VALUES (?, 'root', 'user', 1000, ?)`,
    ).run(
      "user-row",
      JSON.stringify({
        model: { providerID: "openai", id: "gpt-test" },
        credentialID: "sub",
        tokens: { input: 1_000_000 },
      }),
    )

    const result = readApiPricing(
      db,
      [{ id: "openai/gpt-test", pricing: { text: { input: { price: 2 }, output: { price: 5 } } } }],
      { range: { from: 1000, to: 1000 } },
    )
    expect(result).toEqual([
      {
        q: 0,
        provider: "openai",
        model: "gpt-test",
        agent: "build",
        amount: 4,
        priced: 2,
        unpriced: 1,
        unknownRoute: 0,
      },
      {
        q: 0,
        provider: "openai",
        model: "gpt-test",
        agent: "",
        amount: 0,
        priced: 0,
        unpriced: 0,
        unknownRoute: 7,
      },
      {
        q: 0,
        provider: "openai",
        model: "other-model",
        agent: "",
        amount: 0,
        priced: 0,
        unpriced: 1,
        unknownRoute: 0,
      },
    ])
    expect(JSON.stringify(result)).not.toContain("secret")
    expect(readApiPricing(db, [], { range: { from: 0, to: 2000 } })).toHaveLength(3)
  })

  test("missing credential storage or columns make route metadata unknown", () => {
    const legacy = new Database(":memory:")
    legacy.exec(`
      CREATE TABLE session_v2 (id TEXT, fork_session_id TEXT, time_created INTEGER);
      CREATE TABLE session_message (
        id TEXT, session_id TEXT, type TEXT, time_created INTEGER, data TEXT
      );
      INSERT INTO session_v2 VALUES ('root', NULL, 0);
      INSERT INTO session_message VALUES (
        'message', 'root', 'assistant', 1000,
        '{"model":{"providerID":"openai","id":"gpt-test"},"credentialID":"missing",'
        || '"cost":0,"tokens":{"input":1}}'
      );
    `)
    const model = [{ id: "openai/gpt-test", pricing: { text: { input: { price: 2 } } } }]
    try {
      expect(readApiPricing(legacy, model, { range: { from: 0, to: 2000 } })).toMatchObject([
        { unknownRoute: 1, priced: 0 },
      ])
      legacy.exec("CREATE TABLE credential (id TEXT)")
      expect(readApiPricing(legacy, model, { range: { from: 0, to: 2000 } })).toMatchObject([
        { unknownRoute: 1, priced: 0 },
      ])
    } finally {
      legacy.close()
    }
  })

  test("supports session trees and their half-open day range", () => {
    db.query("INSERT INTO credential VALUES ('sub', 'openai', ?)").run(
      subscription("chatgpt-headless"),
    )
    message("at-start", "sub")
    db.query(
      `INSERT INTO session_message
        (id, session_id, type, time_created, data)
        VALUES (?, 'root', 'assistant', 2000, ?)`,
    ).run(
      "at-end",
      JSON.stringify({
        model: { providerID: "openai", id: "gpt-test" },
        credentialID: "sub",
        tokens: { input: 1_000_000 },
      }),
    )
    expect(
      readApiPricing(
        db,
        [
          {
            id: "openai/gpt-test",
            pricing: { text: { input: { price: 2 }, output: { price: 5 } } },
          },
        ],
        { sessionIds: ["root"], window: { from: 1000, to: 2000 } },
      ),
    ).toMatchObject([{ priced: 1, amount: 2, unknownRoute: 0 }])
  })

  test("matches Other agent and unknown focus using the totals agent normalization", () => {
    const isolated = new Database(":memory:")
    isolated.exec(`
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, fork_session_id TEXT, time_created INTEGER);
      CREATE TABLE session_message (
        id TEXT PRIMARY KEY, session_id TEXT, type TEXT, time_created INTEGER, data TEXT
      );
      CREATE TABLE credential (id TEXT PRIMARY KEY, integration_id TEXT, value TEXT NOT NULL);
      INSERT INTO session_v2 VALUES ('root', NULL, 0);
    `)
    try {
      isolated.query("INSERT INTO credential VALUES ('sub', 'openai', ?)").run(subscription())
      message("build", "sub", { agent: "build" }, isolated)
      message("blank", "sub", { agent: "" }, isolated)
      message("unknown", "sub", { agent: "unknown" }, isolated)

      const models = [
        {
          id: "openai/gpt-test",
          pricing: { text: { input: { price: 2 }, output: { price: 5 } } },
        },
      ]
      expect(
        readApiPricing(isolated, models, {
          range: { from: 1000, to: 1000 },
          focus: { kind: "agent", agent: "unknown" },
        }),
      ).toMatchObject([
        { agent: "", priced: 1 },
        { agent: "unknown", priced: 1 },
      ])
      expect(
        readApiPricing(isolated, models, {
          range: { from: 1000, to: 1000 },
          focus: { kind: "other", namedAgents: ["build", "unknown"] },
        }),
      ).toEqual([])
    } finally {
      isolated.close()
    }
  })

  test("requires numeric zero and uses provider/id for model focus and Other exclusions", () => {
    const isolated = new Database(":memory:")
    isolated.exec(`
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, fork_session_id TEXT, time_created INTEGER);
      CREATE TABLE session_message (
        id TEXT PRIMARY KEY, session_id TEXT, type TEXT, time_created INTEGER, data TEXT
      );
      CREATE TABLE credential (id TEXT PRIMARY KEY, integration_id TEXT, value TEXT NOT NULL);
      INSERT INTO session_v2 VALUES ('root', NULL, 0);
    `)
    try {
      isolated.query("INSERT INTO credential VALUES ('sub', 'openai', ?)").run(subscription())
      for (const [id, providerID, modelID, cost] of [
        ["openai-a", "openai", "shared", 0],
        ["openai-b", "openai", "other", 0],
        ["absent", "openai", "absent", undefined],
        ["null", "openai", "null", null],
        ["text", "openai", "text", "0"],
        ["claude", "claude-agent", "claude-sonnet", 0],
      ] as const) {
        const data = {
          model: { providerID, id: modelID },
          credentialID: "sub",
          tokens: { input: 1 },
          ...(cost === undefined ? {} : { cost }),
        }
        isolated
          .query("INSERT INTO session_message VALUES (?, 'root', 'assistant', 1000, ?)")
          .run(id, JSON.stringify(data))
      }
      const all = readApiPricing(isolated, [], { range: { from: 1000, to: 1000 } })
      expect(all).toMatchObject([
        { model: "shared", unpriced: 1 },
        { model: "other", unpriced: 1 },
        { model: "claude-sonnet", unknownRoute: 1 },
      ])
      expect(
        readApiPricing(isolated, [], {
          range: { from: 1000, to: 1000 },
          focus: { kind: "model", model: "openai/shared" },
        }),
      ).toMatchObject([{ model: "shared", unpriced: 1 }])
      expect(
        readApiPricing(isolated, [], {
          range: { from: 1000, to: 1000 },
          focus: { kind: "other", namedModels: ["openai/shared"] },
        }),
      ).toMatchObject([
        { model: "other", unpriced: 1 },
        { model: "claude-sonnet", unknownRoute: 1 },
      ])
    } finally {
      isolated.close()
    }
  })
})
