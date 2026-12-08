import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { seedLocalScale } from "./seedLocalScale.js";

const originalDbName = process.env.DB_NAME;
const originalDemoFlag = process.env.LOCAL_DEMO_SEED;

afterEach(() => {
  if (originalDbName === undefined) delete process.env.DB_NAME;
  else process.env.DB_NAME = originalDbName;
  if (originalDemoFlag === undefined) delete process.env.LOCAL_DEMO_SEED;
  else process.env.LOCAL_DEMO_SEED = originalDemoFlag;
});

test("la muestra ampliada exige habilitación explícita", async () => {
  process.env.DB_NAME = "invernadero_uabc";
  delete process.env.LOCAL_DEMO_SEED;
  await assert.rejects(seedLocalScale(), /LOCAL_DEMO_SEED=true/);
});

test("la muestra ampliada se niega a apuntar a otra base", async () => {
  process.env.DB_NAME = "otra_base";
  process.env.LOCAL_DEMO_SEED = "true";
  await assert.rejects(seedLocalScale(), /base local invernadero_uabc/);
});
