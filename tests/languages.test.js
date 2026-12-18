import assert from "node:assert/strict";
import test from "node:test";
import { detectNllbSource } from "../languages.js";

test("maps Whisper language labels to NLLB source-language codes", () => {
  assert.equal(detectNllbSource("english"), "eng_Latn");
  assert.equal(detectNllbSource("zh"), "zho_Hans");
  assert.equal(detectNllbSource("Japanese"), "jpn_Jpan");
});

test("returns no source-language mapping for an unknown or missing label", () => {
  assert.equal(detectNllbSource("unknown"), undefined);
  assert.equal(detectNllbSource(undefined), undefined);
});
