# Bad tool vs. good tool

Compare `comparison/bad-save.ts` (the deliberately bad `save` tool) with `src/tools/create-note.ts` (the good `create_note` tool).

| Aspect | Good: `create_note` | Bad: `save` |
| --- | --- | --- |
| Name | `create_note` says exactly what it does. | `save` could save anything. |
| Description | Explains when to use it and that the server generates the ID. | No description, so the model has to guess. |
| Input schema | Required `title` (1–120 chars) and `content` (1–2000 chars); `category` is a fixed enum. | Optional vague `name`; unbounded `text`; free-string `type`; no limits or enum. |
| Output | Short text plus `structuredContent` with the new note and its ID. | Just `"Saved."`, with no ID for follow-up calls. |
| Annotations | `readOnlyHint: false`, `destructiveHint: false` tells the host it writes safely. | None, so the host assumes the worst and may ask unnecessary questions. |
| Errors | Bad input is rejected by the schema, and storage failures return a clear retry message. | Invalid input or storage failures can produce unclear results. |

## Why the good version gets called correctly more often

The model never reads the code. It chooses a tool from its name, description and schema. `create_note` clearly says *what it does*, *when to use it*, *what inputs are required* and *what it returns*. That helps the model pick it for “add a note” requests and fill in the right arguments. `save` is vague, accepts almost anything, and gives no useful result back, so the model is more likely to choose the wrong tool, send bad input, or lose track of the note it just created.
