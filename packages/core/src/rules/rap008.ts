import { executed, pick } from "../model";
import type { Rule } from "./rule";

export const rap008: Rule = {
  id: "RAP008",
  title: "Draft validation reports messages without a state area",
  severity: "info",
  check(bo) {
    const { document } = bo;
    if (!document.draft) {
      return [];
    }
    const onDraft = new Set(
      document.entities.flatMap((entity) =>
        [...pick(entity, "prepare"), ...pick(entity, "determineAction")].flatMap((runner) =>
          runner.executes.map((ref) => executed(document, entity, ref)),
        ),
      ),
    );
    return document.entities.flatMap((entity) =>
      pick(entity, "validation")
        .filter((validation) => onDraft.has(validation))
        .flatMap((validation) => {
          const handler = bo.handlerFor(entity, validation);
          const message = handler?.body.find(({ code }) => /%msg\b/i.test(code));
          return handler && message && !handler.body.some(({ code }) => /%state_area\b/i.test(code))
            ? [
                {
                  message: `Validation ${validation.name.text} reports its messages without %state_area: they are transition messages, shown once and not kept with the draft.`,
                  uri: handler.uri,
                  range: message.range,
                  anchor: validation.name.range,
                },
              ]
            : [];
        }),
    );
  },
};
