import assert from 'node:assert/strict'
import { SourceTextModule, SyntheticModule } from 'node:vm'
import { CsstsInit, RuntimeStore, generateCsstsAtomModule, generateStylesCss, transformCssTs } from 'cssts-compiler'
import { OvsParser, ovsTransformBase, ovsTransformFile, vitePluginOvsTransform } from '../src/index.ts'

class ReflectionProbe {
  label = 'probe'
}
const reflectionProbe = new ReflectionProbe()
const enumerableProbeKeys: string[] = []
for (const key in reflectionProbe) enumerableProbeKeys.push(key)
assert.deepEqual(enumerableProbeKeys, ['label'])
assert.equal((reflectionProbe as unknown as { getClass(): { getName(): string } }).getClass().getName(),
  'ReflectionProbe')

for (const declaration of ['const', 'let']) {
  const parser = new OvsParser(`import { value } from 'dep';\nexport ${declaration} answer = value;`)
  const cst = parser.parseCompleteProgram()
  assert.equal(cst.getName(), 'OvsProgram')
  assert.equal(cst.getChildren().size(), 2, `export ${declaration} must be included in the CST`)
  assert.equal(parser.parsedTokens.at(-1)?.tokenValue, ';')
}

const functionParser = new OvsParser('export const answer = () => { return 42; };')
assert.equal(functionParser.parseCompleteProgram().getChildren().size(), 1)
assert.equal(functionParser.parsedTokens.at(-1)?.tokenValue, ';')

const renderParser = new OvsParser('export const render = () => { return div(class = "test") { "yes" } }')
assert.equal(renderParser.parseCompleteProgram().getChildren().size(), 1)
assert.equal(renderParser.parsedTokens.at(-1)?.tokenValue, '}')
const renderAst = ovsTransformFile('export const render = (label) => { return div(class = label) { "yes" } }').ast
assert.equal((renderAst?.body.at(-1) as any)?.declaration?.declarations[0]?.id?.name, 'render')

const { code } = vitePluginOvsTransform(`export const answer = 0x2a;\nexport let message = 'hello';`)
assert.match(code, /\bexport const answer = 0x2a;/)
assert.match(code, /\bexport let\s+message = 'hello';/)
const exports = await import(`data:text/javascript,${encodeURIComponent(code)}`)
assert.equal(exports.answer, 42)
assert.equal(exports.message, 'hello')

const groupedSource = [
  'const values = [];',
  ...Array.from({ length: 10 }, (_, index) => `values.push(${index});`),
  'export const result = values;',
].join('\n')
const groupedParser = new OvsParser(groupedSource)
const groupedProgram = groupedParser.parseCompleteProgram()
function serializeCst(node: ReturnType<OvsParser['parseCompleteProgram']>): object {
  const children = node.getChildren()
  const location = node.getLoc()
  const start = location?.getStart()
  const end = location?.getEnd()
  return {
    __qin_field_name: node.getName(),
    __qin_field_value: node.getValue(),
    __qin_field_children: children == null ? [] : Array.from({ length: children.size() }, (_, index) => serializeCst(children.get(index))),
    __qin_field_loc: start && end ? {
      type: node.getName(),
      value: node.getValue(),
      newLine: location.getNewLine(),
      start: { line: start.getLine(), column: start.getColumn(), index: start.getIndex() },
      end: { line: end.getLine(), column: end.getColumn(), index: end.getIndex() },
    } : undefined,
  }
}
const items = groupedProgram.getChildren()
const grouped = vitePluginOvsTransform(groupedSource, {
  parsedInput: {
    source: groupedSource,
    tokens: groupedParser.parsedTokens,
    cst: {
      __qin_field_name: 'OvsProgram',
      __qin_field_children: [{
        __qin_field_name: 'ModuleItemList',
        __qin_field_children: Array.from({ length: items.size() }, (_, index) => serializeCst(items.get(index))),
      }],
    },
  },
}).code
const groupedModule = await import(`data:text/javascript,${encodeURIComponent(grouped)}`)
assert.deepEqual(groupedModule.result, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])

const operators = vitePluginOvsTransform(`
  let count = 10;
  const before = count++;
  const after = --count;
  const base = { before, count: before, nested: { value: after } };
  export const result = { ...base, count: count + 1 };
`).code
const operatorModule = await import(`data:text/javascript,${encodeURIComponent(operators)}`)
assert.deepEqual(operatorModule.result, { before: 10, count: 11, nested: { value: 10 } })

const localDeclarations = vitePluginOvsTransform(`
  let counter = 1;
  let { amount } = { amount: 9 };
  while (counter < 3) { counter++; }
  export const result = counter + amount;
`).code
const localModule = await import(`data:text/javascript,${encodeURIComponent(localDeclarations)}`)
assert.equal(localModule.result, 12)

const loops = vitePluginOvsTransform(`
  let total = 0;
  for (let i = 0; i < 3; i++) { total += i; }
  for (const amount of [4, 5]) { total += amount; }
  for await (const amount of [6, 7]) { total += amount; }
  export const loopTotal = total;
`).code
assert.match(loops, /for await\s*\(/)
assert.equal(loops.match(/for await\s*\(/g)?.length, 1)
const loopModule = await import(`data:text/javascript,${encodeURIComponent(loops)}`)
assert.equal(loopModule.loopTotal, 25)

const contextualLoops = vitePluginOvsTransform(`
  let total = 0;
  const obj = { of: 0, in: true };
  for (let of = 0; of < 2; of++) { total += of; }
  for (obj.of = 0; obj.of < 1 && obj.in; obj.of++) { total++; }
  for (const of of [2, 3]) { total += of; }
  for (const key in obj) { total += key.length; }
  for await (const item of [4]) { total += item; }
  for (const item of \`\${obj.of}\${obj.in}\`) { total++; }
  export const loopTotal = total;
`).code
const contextualLoopModule = await import(`data:text/javascript,${encodeURIComponent(contextualLoops)}`)
assert.equal(contextualLoopModule.loopTotal, 20)

const regexLoop = vitePluginOvsTransform(`
  let output = "";
  for (const value of /[;)]/.exec(")")) { output += value; }
  for await (const of of /a/g.exec("a")) { output += of; }
  for (const value of /=/.exec("=")) { output += value; }
  const of = 8, a = 2, g = 2;
  const obj = { of };
  for (obj.of / a / g; ; ) { output += of / a / g; break; }
  export { output };
`).code
const regexLoopModule = await import(`data:text/javascript,${encodeURIComponent(regexLoop)}`)
assert.equal(regexLoopModule.output, ')a=2')

const renderLoop = vitePluginOvsTransform(`
  div {
    for (const item of [1, 2, 3, 4]) {
      if (item === 1) continue;
      if (item === 4) break;
      if (item > 1) {
        p { item }
      }
    }
  }
`).code
const html = Object.fromEntries(['div', 'p', 'button'].map(tag => [tag, (props, children) => ({ tag, props, children })]))
const runtime = new SyntheticModule(['$OvsHtmlTag', 'defineOvsComponent', 'defineReactiveExpression'], function () {
  this.setExport('$OvsHtmlTag', html)
  this.setExport('defineOvsComponent', render => render)
  this.setExport('defineReactiveExpression', evaluate => evaluate)
})
const renderModule = new SourceTextModule(renderLoop)
await renderModule.link(specifier => {
  assert.equal(specifier, 'ovsjs')
  return runtime
})
await renderModule.evaluate()
const view = resolveRender((renderModule.namespace as { default: (props: object) => any }).default({}))
const paragraphs = renderChildren(view.children)
assert.deepEqual(Array.from(paragraphs, p => [p.tag, resolveRender(p.children[0])]), [['p', 2], ['p', 3]])

const namedView = vitePluginOvsTransform(`
  const view = 'ordinary identifier';
  export const clicks = [];
  view Counter(props) {
    button(title = props.label; onClick(event) { clicks.push(event.detail); }) {
      view
      props.label
    }
  }
  export { Counter as NamedCounter };
`).code
assert.equal(namedView.match(/\bdefineOvsComponent\s*\(/g)?.length, 1)
const namedViewModule = new SourceTextModule(namedView)
await namedViewModule.link(specifier => {
  assert.equal(specifier, 'ovsjs')
  return runtime
})
await namedViewModule.evaluate()
const rendered = resolveRender((namedViewModule.namespace as any).NamedCounter({ label: 'next' }))
assert.equal(rendered.tag, 'button')
assert.equal(rendered.props.title, 'next')
assert.deepEqual(Array.from(rendered.children, child => typeof child === 'function' ? child() : child),
  ['ordinary identifier', 'next'])
rendered.props.onClick({ detail: 42 })
assert.deepEqual(Array.from((namedViewModule.namespace as any).clicks), [42])

const effectView = vitePluginOvsTransform(`
  export const effects = [];
  view Observe(props) {
    #{ effects.push("factory:" + props.label); }
    div {
      const value = props.read();
      #{ effects.push("child:" + value); }
      value
    }
  }
  export { Observe };
`).code
const effectModule = new SourceTextModule(effectView)
await effectModule.link(specifier => {
  assert.equal(specifier, 'ovsjs')
  return runtime
})
await effectModule.evaluate()
const { Observe, effects } = effectModule.namespace as any
let current = 0
const renderChild = Observe({ label: 'first', read: () => current })
assert.equal(typeof renderChild, 'function')
assert.deepEqual(Array.from(effects), ['factory:first'])
assert.deepEqual(renderChildren(renderChild().children), [0])
current++
assert.deepEqual(renderChildren(renderChild().children), [1])
assert.deepEqual(Array.from(effects), ['factory:first', 'child:0', 'child:1'])

function resolveRender(render: any): any {
  return typeof render === 'function' ? render() : render
}

function renderChildren(children: any[]): any[] {
  return children.flatMap(child => {
    const rendered = resolveRender(child)
    return Array.isArray(rendered) ? renderChildren(rendered) : [rendered]
  })
}

const computedProps = vitePluginOvsTransform(`
  const keys = ['title'];
  const disabled = false;
  const defaults = { id: 'spread', title: 'old' };
  export const clicks = [];
  view Action() {
    button(...defaults; [keys[0]] = 'new'; disabled; onClick(event) {
      clicks.push(event.detail);
    }) { "action" }
  }
  export { Action };
`).code
const computedPropsModule = new SourceTextModule(computedProps)
await computedPropsModule.link(specifier => {
  assert.equal(specifier, 'ovsjs')
  return runtime
})
await computedPropsModule.evaluate()
const action = resolveRender((computedPropsModule.namespace as any).Action({}))
assert.equal(action.props.id, 'spread')
assert.equal(action.props.title, 'new')
assert.equal(action.props.disabled, false)
action.props.onClick({ detail: 42 })
assert.deepEqual(Array.from((computedPropsModule.namespace as any).clicks), [42])

const rootsModule = new SourceTextModule(vitePluginOvsTransform(`
  let title = "first";
  button(title = title) { "before" }
  const next = "second";
  title = next;
  button(title = title) { "after" }
`).code)
await rootsModule.link(specifier => {
  assert.equal(specifier, 'ovsjs')
  return runtime
})
await rootsModule.evaluate()
const roots = (rootsModule.namespace as { default: (props: object) => any[] }).default({})
assert.deepEqual(Array.from(roots, root => [root.props.title, resolveRender(root.children[0])]),
  [['first', 'before'], ['second', 'after']])

const longProps = Array.from({ length: 72 }, (_, index) => `item${index} = ${index}`).join('; ')
const longPropsModule = new SourceTextModule(vitePluginOvsTransform(`button(${longProps}) { "long props" }`).code)
await longPropsModule.link(specifier => {
  assert.equal(specifier, 'ovsjs')
  return runtime
})
await longPropsModule.evaluate()
const longPropsButton = resolveRender((longPropsModule.namespace as { default: (props: object) => any }).default({}))
assert.equal(Object.keys(longPropsButton.props).length, 72)
assert.equal(longPropsButton.props.item71, 71)

const longBinding = Array.from({ length: 96 }, (_, index) => `item${index}`).join(', ')
const longLoop = vitePluginOvsTransform(`
  export function pick(rows) {
    for (const [${longBinding}] of rows) { return item95; }
  }
`).code
const longLoopModule = await import(`data:text/javascript,${encodeURIComponent(longLoop)}`)
assert.equal(longLoopModule.pick([Array.from({ length: 96 }, (_, index) => index)]), 95)

const renderSwitchTry = vitePluginOvsTransform(`
  div {
    for (const item of [1, 2, 3]) {
      try {
        switch (item) {
          case 1: continue;
          case 2: p { "case" } break;
          default: throw new Error("example");
        }
      } catch {
        p { "catch" }
      } finally {
        p { item }
      }
    }
  }
`).code
const switchTryModule = new SourceTextModule(renderSwitchTry)
await switchTryModule.link(specifier => {
  assert.equal(specifier, 'ovsjs')
  return runtime
})
await switchTryModule.evaluate()
const switchTryView = resolveRender((switchTryModule.namespace as { default: (props: object) => any }).default({}))
const switchTryParagraphs = renderChildren(switchTryView.children)
assert.deepEqual(Array.from(switchTryParagraphs, p => p.children.map(child => typeof child === 'function' ? child() : child)[0]),
  [1, 'case', 2, 'catch', 3])

const renderPropError = vitePluginOvsTransform(`
  export const effects = [];
  function fail() {
    effects.push("throw");
    throw new Error("props");
  }
  export default div {
    try {
      button(title = fail()) {
        const label = "unreachable";
        label
      }
    } catch (error) {
      #{ effects.push("caught:" + error.message); }
      p { "caught" }
    } finally {
      #{ effects.push("finally"); }
    }
  }
`).code
const renderPropErrorModule = new SourceTextModule(renderPropError)
await renderPropErrorModule.link(specifier => {
  assert.equal(specifier, 'ovsjs')
  return runtime
})
await renderPropErrorModule.evaluate()
const { default: ErrorView, effects: propEffects } = renderPropErrorModule.namespace as any
const caughtParagraphs = renderChildren(resolveRender(ErrorView({})).children)
assert.deepEqual(Array.from(caughtParagraphs, p => resolveRender(p.children[0])), ['caught'])
assert.deepEqual(Array.from(propEffects), ['throw', 'caught:props', 'finally'])

const languageCases = vitePluginOvsTransform(`
  class Base { constructor(name) { this.name = name; } }
  class Derived extends Base {
    constructor(name) { super(name); }
    describe() { return \`name: \${this.name}\`; }
  }
  const [first, , third, ...rest] = [1, 2, 3, 4, 5];
  const { name: userName } = { name: 'Ada' };
  const combined = [first, ...rest, third];
  let status = '';
  try { JSON.parse('!'); } catch (error) { status = error.name; } finally { status += '!'; }
  export const values = [new Derived(userName).describe(), first, third, rest, status, combined];
`).code
const languageModule = await import(`data:text/javascript,${encodeURIComponent(languageCases)}`)
assert.deepEqual(languageModule.values, ['name: Ada', 1, 3, [4, 5], 'SyntaxError!', [1, 4, 5, 3]])

const crlfTemplate = vitePluginOvsTransform('export const text = `first\r\nsecond\r\nthird\r`;').code
const templateModule = await import(`data:text/javascript,${encodeURIComponent(crlfTemplate)}`)
assert.equal(templateModule.text, 'first\nsecond\nthird\n')

const separateStatements = new OvsParser('let\nvalue;').parseCompleteProgram()
assert.equal(separateStatements.getChildren().size(), 2)

const dependency = 'data:text/javascript,export const amount = 42'
const reexport = vitePluginOvsTransform(
  `import { amount as imported, amount } from '${dependency}';
  export { amount as forwarded } from '${dependency}';
  export const answer = imported + amount;`,
).code
const importedModule = await import(`data:text/javascript,${encodeURIComponent(reexport)}`)
assert.equal(importedModule.answer, 84)
assert.equal(importedModule.forwarded, 42)

const state = vitePluginOvsTransform(
  'const settings = { enabled: true, count: 3 }; export const state = { count: settings.count, label: settings.enabled && settings.count > 0 ? "ready" : "waiting" };',
).code
const stateModule = await import(`data:text/javascript,${encodeURIComponent(state)}`)
assert.deepEqual(stateModule.state, { count: 3, label: 'ready' })

const noRender = vitePluginOvsTransform('div { #{ const marker = 7; console.log(marker); } span { "content" } }').code
assert.match(noRender, /const\s+marker\s*=\s*7/)
assert.match(noRender, /console\.log\(marker\)/)
assert.match(noRender, /\$OvsHtmlTag\.span/)

const callAst = ovsTransformFile('export const invoke = () => Math.abs(7);').ast
const declaration = (callAst?.body[0] as any)?.declaration
const arrow = declaration?.declarations[0]?.init
assert.equal(arrow?.returnType, null)
assert.equal(arrow?.body?.type, 'CallExpression')
assert.equal(arrow?.body?.typeParameters, null)
assert.equal(arrow?.body?.arguments.length, 1)
assert.equal(arrow?.body?.arguments[0].type, 'Literal')

const globalStyles = new Set<string>()
const configuredStyles = {
  classPrefix: 'probe-',
  pseudoClassConfig: { hover: { opacity: '0.9' } },
  classGroup: { interactive: ['hover', 'colorBlue'] },
}
const styled = vitePluginOvsTransform('button(class = css { hover, interactive }) { "styled" }',
  { cssts: configuredStyles, globalStyles })
assert.match(styled.code, /csstsAtom\.interactive/)
vitePluginOvsTransform('div(class = css { displayFlex }) { "next" }',
  { cssts: configuredStyles, globalStyles })
transformCssTs('export const style = css { padding12px };')
assert.equal(RuntimeStore.getUsedStyles(), globalStyles)
assert.deepEqual([...globalStyles].sort(), ['displayFlex', 'hover', 'interactive', 'padding12px'])
assert.match(generateCsstsAtomModule(), /interactive: \{ 'probe-interactive': true \}/)
assert.match(generateStylesCss(), /\.probe-interactive:hover \{ opacity: 0\.9; \}/)
CsstsInit.init()
assert.equal(RuntimeStore.getUsedStyles().size, 0)
assert.equal(globalStyles.size, 4)

for (const transform of [ovsTransformBase, ovsTransformFile, vitePluginOvsTransform]) {
  assert.throws(() => transform("import { value } from 'dep';\n}"), {
    name: 'SyntaxError', message: /OVS parse failed.*RBrace/,
  })
  assert.throws(() => transform('export'), {
    name: 'SyntaxError', message: /OVS parse failed.*EOF.*source offset 6$/,
  })
  assert.throws(() => transform('div { "unterminated }'), {
    name: 'SyntaxError', message: 'OVS lexical error at source offset 6',
  })
  assert.throws(() => transform('export const render = () => { return div({ class: "x" }) { "child" } };'), {
    name: 'SyntaxError', message: /OVS parse failed.*LBrace/,
  })
}
