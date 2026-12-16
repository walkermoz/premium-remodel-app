import { readFileSync } from "node:fs";
import { reviseBuiltinDocument } from "../../lib/paperwork-builtins";

// Exercise the actual server-side editable-field validation without a database
// or any production credentials. The parent passes a serialized draft payload.
const input = JSON.parse(readFileSync(0, "utf8"));
process.stdout.write(
  JSON.stringify(
    reviseBuiltinDocument(input.document, input.values, input.recipients),
  ),
);
