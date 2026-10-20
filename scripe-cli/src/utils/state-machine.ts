/**
 * State-machine domain actions for enum properties.
 *
 * Spec grammar (shell-safe — no `;`, `>`, `|`-only-in-values): 
 *   Field:Action=From1|From2~To/Action2=From~To
 *   e.g. "Status:Send=Draft~Sent/MarkPaid=Sent|Overdue~Paid"
 */
import type { ParsedProperty } from "../parsers/property-parser.js";

export interface StateTransition {
      action: string;
      from: string[];
      to: string;
}

export interface StateMachine {
      field: string;
      transitions: StateTransition[];
}

const IDENT = /^[A-Za-z][A-Za-z0-9]*$/;

export function parseStateMachine(spec: string): StateMachine {
      const idx = spec.indexOf(":");
      if (idx <= 0) throw new Error(`Invalid state machine "${spec}". Expected Field:Action=From~To[/Action2=...]`);
      const field = spec.slice(0, idx).trim();
      if (!IDENT.test(field)) throw new Error(`Invalid state field "${field}"`);
      const transitions = spec.slice(idx + 1).split("/").map((t) => t.trim()).filter(Boolean).map((t) => {
            const m = t.match(/^([A-Za-z][A-Za-z0-9]*)=([^~]+)~([A-Za-z][A-Za-z0-9]*)$/);
            if (!m) throw new Error(`Invalid transition "${t}". Expected Action=From1|From2~To`);
            const from = m[2].split("|").map((f) => f.trim()).filter(Boolean);
            if (from.length === 0 || from.some((f) => !IDENT.test(f))) throw new Error(`Invalid 'from' states in "${t}"`);
            return { action: m[1], from, to: m[3] };
      });
      if (transitions.length === 0) throw new Error("State machine needs at least one transition");
      const actions = new Set<string>();
      for (const t of transitions) {
            if (actions.has(t.action)) throw new Error(`Duplicate action "${t.action}"`);
            actions.add(t.action);
      }
      return { field, transitions };
}

export function formatStateMachine(sm: StateMachine): string {
      return `${sm.field}:${sm.transitions.map((t) => `${t.action}=${t.from.join("|")}~${t.to}`).join("/")}`;
}

/** Validate against the parsed properties: the field must be an enum and every state must exist. */
export function validateStateMachine(sm: StateMachine, properties: ParsedProperty[]): void {
      const prop = properties.find((p) => p.name === sm.field);
      if (!prop) throw new Error(`State machine field "${sm.field}" is not a property`);
      if (!prop.isEnum) throw new Error(`State machine field "${sm.field}" must be an enum property`);
      const states = new Set(prop.enumValues ?? []);
      for (const t of sm.transitions) {
            for (const s of [...t.from, t.to]) {
                  if (!states.has(s)) {
                        throw new Error(`Transition "${t.action}" references unknown state "${s}" (enum has: ${[...states].join(", ")})`);
                  }
            }
      }
}

/** C# domain methods (indented for placement inside the entity class body). */
export function renderStateMachineCsharp(sm: StateMachine, enumType: string, entityName: string): string {
      return sm.transitions.map((t) => {
            const allowed = t.from.map((f) => `${enumType}.${f}`).join(" or ");
            return [
                  "",
                  "    /// <summary>",
                  `    /// ${t.action}: ${t.from.join(" | ")} → ${t.to}`,
                  "    /// </summary>",
                  `    public void ${t.action}()`,
                  "    {",
                  `        if (${sm.field} is not (${allowed}))`,
                  `            throw new InvalidOperationException($"Cannot ${t.action} ${entityName} from state '{${sm.field}}'.");`,
                  "",
                  `        ${sm.field} = ${enumType}.${t.to};`,
                  `        AddDomainEvent(new ${entityName}UpdatedEvent(Id));`,
                  "    }",
            ].join("\n");
      }).join("\n");
}
