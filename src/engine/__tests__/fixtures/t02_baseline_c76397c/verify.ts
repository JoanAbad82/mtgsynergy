import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { expect } from "vitest";
import provenance from "./provenance.json";

export function verifyFrozenT02Sources() {
  expect(provenance.commit).toBe("c76397c514e8192e17ea5ebaac0a81cafb4abf1c");
  for (const [name, record] of Object.entries(provenance.files)) {
    let source = readFileSync(new URL(name, import.meta.url), "utf8");
    expect(createHash("sha256").update(source).digest("hex")).toBe(record.fixture_sha256);
    for (const [original, relocated] of Object.entries(record.import_relocations)) {
      source = source.replaceAll('from "' + relocated + '"', 'from "' + original + '"');
    }
    expect(createHash("sha256").update(source).digest("hex")).toBe(record.original_sha256);
  }
}
