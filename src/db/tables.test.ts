import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TABLES, type TableDef } from "./tables";

/**
 * The tables exist twice: in src/db/tables.ts (tests, local development) and in
 * infra/template.yaml (AWS). This keeps the two from drifting apart.
 */
const template = readFileSync(path.resolve(__dirname, "../../infra/template.yaml"), "utf8");

function block(name: string): string {
  const start = template.indexOf(`TableName: !Sub "tradesage-\${StageName}-${name}"`);
  expect(start, `table ${name} missing from infra/template.yaml`).toBeGreaterThan(-1);
  const end = template.indexOf("Type: AWS::", start);
  return template.slice(start, end === -1 ? undefined : end);
}

describe("DynamoDB table definitions", () => {
  it("declares every table in the AWS template with the same keys and indexes", () => {
    for (const def of Object.values(TABLES) as TableDef[]) {
      const b = block(def.name);
      expect(b).toContain(`{ AttributeName: ${def.pk.name}, KeyType: HASH }`);
      if (def.sk) expect(b).toContain(`{ AttributeName: ${def.sk.name}, KeyType: RANGE }`);
      for (const i of def.indexes ?? []) {
        expect(b).toContain(`IndexName: ${i.name}`);
        expect(b).toContain(`[{ AttributeName: ${i.pk.name}, KeyType: HASH }${i.sk ? `, { AttributeName: ${i.sk.name}, KeyType: RANGE }` : ""}]`);
      }
      if (def.ttl) expect(b).toContain(`TimeToLiveSpecification: { AttributeName: ${def.ttl}, Enabled: true }`);
    }
    expect(template.match(/Type: AWS::DynamoDB::Table/g)).toHaveLength(Object.keys(TABLES).length);
  });
});
