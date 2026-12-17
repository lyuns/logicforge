import type { StateMachineConfig } from '../types';
import { normalizeTransitionList } from '../types';
import { collectStateIndex } from './stateTree';

export type CodegenLanguage = 'typescript-xstate' | 'rust-enum' | 'go-fsm';

/**
 * Multi-language code skeleton generator (supports flat, nested compound, and parallel statecharts).
 */
export function generateCodeSkeleton(
  machine: StateMachineConfig,
  lang: CodegenLanguage,
): string {
  const index = collectStateIndex(machine);
  const states = index.paths;
  const events = new Set<string>();
  for (const info of index.nodes.values()) {
    for (const ev of Object.keys(info.node.on ?? {})) events.add(ev);
  }
  const eventList = Array.from(events);

  if (lang === 'typescript-xstate') {
    const unionEvents =
      eventList.length > 0
        ? eventList.map((e) => `{ type: '${e}' }`).join(' | ')
        : `{ type: 'PING' }`;
    return [
      `import { setup } from 'xstate';`,
      ``,
      `export type ${toPascal(machine.id)}Event = ${unionEvents};`,
      ``,
      `export const ${toCamel(machine.id)}Machine = setup({`,
      `  types: {`,
      `    events: {} as ${toPascal(machine.id)}Event,`,
      `  },`,
      `}).createMachine(${JSON.stringify(machine, null, 2)});`,
    ].join('\n');
  }

  if (lang === 'rust-enum') {
    const enumName = `${toPascal(machine.id)}State`;
    const eventName = `${toPascal(machine.id)}Event`;
    const arms: string[] = [];
    for (const sid of states) {
      const node = index.nodes.get(sid)!.node;
      for (const [ev, def] of Object.entries(node.on ?? {})) {
        const first = normalizeTransitionList(def)[0];
        if (first?.target) {
          arms.push(
            `            (${enumName}::${toPascal(sid)}, ${eventName}::${toPascal(ev)}) => Ok(${enumName}::${toPascal(first.target)}),`,
          );
        }
      }
    }
    return [
      `#[derive(Debug, Clone, Copy, PartialEq, Eq)]`,
      `pub enum ${enumName} {`,
      ...states.map((s) => `    ${toPascal(s)},`),
      `}`,
      ``,
      `#[derive(Debug, Clone, Copy, PartialEq, Eq)]`,
      `pub enum ${eventName} {`,
      ...eventList.map((e) => `    ${toPascal(e)},`),
      `}`,
      ``,
      `impl ${enumName} {`,
      `    pub fn transition(self, event: ${eventName}) -> Result<Self, &'static str> {`,
      `        match (self, event) {`,
      ...arms,
      `            _ => Err("invalid state transition"),`,
      `        }`,
      `    }`,
      `}`,
    ].join('\n');
  }

  // Go FSM skeleton
  const typeName = `${toPascal(machine.id)}State`;
  return [
    `package fsm`,
    ``,
    `type ${typeName} string`,
    ``,
    `const (`,
    ...states.map((s) => `\tState${toPascal(s)} ${typeName} = "${s}"`),
    `)`,
    ``,
    `func Transition(curr ${typeName}, event string) ${typeName} {`,
    `\tswitch curr {`,
    ...states.map((s) => {
      const node = index.nodes.get(s)?.node;
      const cases = Object.entries(node?.on ?? {})
        .map(([ev, def]) => {
          const target = normalizeTransitionList(def)[0]?.target ?? s;
          return `\t\tif event == "${ev}" { return State${toPascal(target)} }`;
        })
        .join('\n');
      return `\tcase State${toPascal(s)}:\n${cases || '\t\t// terminal state'}`;
    }),
    `\t}`,
    `\treturn curr`,
    `}`,
  ].join('\n');
}

function toPascal(raw: string): string {
  return (
    raw
      .split(/[^a-zA-Z0-9]+/)
      .filter(Boolean)
      .map((s) => s[0]!.toUpperCase() + s.slice(1).toLowerCase())
      .join('') || 'Machine'
  );
}

function toCamel(raw: string): string {
  const p = toPascal(raw);
  return p[0]!.toLowerCase() + p.slice(1);
}
