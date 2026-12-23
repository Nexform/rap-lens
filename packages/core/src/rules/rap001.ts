import { executed, pick } from "../model";
import type { Rule } from "./rule";

export const rap001: Rule = {
  id: "RAP001",
  title: "Validation is not part of the draft determine action Prepare",
  severity: "info",
  check({ source, document }) {
    if (!document.draft) {
      return [];
    }
    const owner = document.entities.find((entity) => pick(entity, "prepare").length > 0);
    const prepare = owner && pick(owner, "prepare")[0];
    if (!owner || !prepare) {
      return [];
    }
    const checked = new Set(prepare.executes.map((ref) => executed(document, owner, ref)));
    return document.entities.flatMap((entity) =>
      pick(entity, "validation")
        .filter((validation) => !checked.has(validation))
        .map((validation) => ({
          message: `Validation ${validation.name.text} is not listed in the draft determine action Prepare, so draft data is not checked by it before activation.`,
          uri: source.uri,
          range: validation.name.range,
          anchor: validation.name.range,
        })),
    );
  },
};
