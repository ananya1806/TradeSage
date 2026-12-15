import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    include: ["src/**/*.test.ts"],
    testTimeout: 30000,
    hookTimeout: 30000,
    // Tests that touch data run against DynamoDB Local (started here, or CI's container).
    globalSetup: ["src/test/dynamodb-local.ts"],
    // DynamoDB Local accepts any credentials; these keep the SDK from looking for real ones.
    env: { AWS_ACCESS_KEY_ID: "local", AWS_SECRET_ACCESS_KEY: "local", AWS_REGION: "us-east-1" },
  },
});
