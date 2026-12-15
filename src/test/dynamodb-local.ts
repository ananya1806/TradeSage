import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { existsSync } from "node:fs";
import type { TestProject } from "vitest/node";

/**
 * Vitest global setup: gives the tests a DynamoDB to run against.
 * - DYNAMODB_ENDPOINT set (CI runs the amazon/dynamodb-local container): use it.
 * - Otherwise start DynamoDB Local from DYNAMODB_LOCAL_DIR (default ../dynamodb-local/app,
 *   the folder holding DynamoDBLocal.jar), in memory, on a free port. Needs Java.
 */
declare module "vitest" {
  export interface ProvidedContext {
    dynamoEndpoint: string;
  }
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, () => {
      const addr = srv.address();
      srv.close(() => (typeof addr === "object" && addr ? resolve(addr.port) : reject(new Error("no port"))));
    });
  });
}

async function waitUntilUp(url: string, ms = 20_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      await fetch(url, { method: "POST" });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`DynamoDB Local did not start at ${url}`);
}

let proc: ChildProcess | undefined;

export default async function setup(project: TestProject) {
  let endpoint = process.env.DYNAMODB_ENDPOINT;
  if (!endpoint) {
    const dir = path.resolve(process.env.DYNAMODB_LOCAL_DIR ?? path.join(__dirname, "../../../dynamodb-local/app"));
    const jar = path.join(dir, "DynamoDBLocal.jar");
    if (!existsSync(jar)) throw new Error(`DynamoDB Local not found at ${jar}. Set DYNAMODB_LOCAL_DIR or DYNAMODB_ENDPOINT (see aws-migration/handover/HANDOVER.md).`);
    const port = await freePort();
    proc = spawn("java", [`-Djava.library.path=${path.join(dir, "DynamoDBLocal_lib")}`, "-jar", jar, "-inMemory", "-port", String(port)], { cwd: dir, stdio: "ignore" });
    endpoint = `http://127.0.0.1:${port}`;
  }
  await waitUntilUp(endpoint);
  project.provide("dynamoEndpoint", endpoint);
  return () => {
    proc?.kill();
  };
}
