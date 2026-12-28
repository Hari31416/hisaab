// Creates .dev.vars with a random admin key. Leaves an existing file alone.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

try {
  writeFileSync(".dev.vars", `ADMIN_KEY=${randomBytes(32).toString("hex")}\n`, { flag: "wx", mode: 0o600 });
  console.log("Created .dev.vars with a new ADMIN_KEY");
} catch (e) {
  if (e.code !== "EEXIST") throw e;
  console.log(".dev.vars already exists, leaving it as is");
}
