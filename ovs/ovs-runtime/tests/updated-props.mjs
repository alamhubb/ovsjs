import assert from 'node:assert/strict'
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue'
import { defineOvsComponent, defineReactiveExpression } from '../dist/index.mjs'

function node(text = '') {
    return { text, children: [], parent: null }
}

function remove(child) {
    const parent = child.parent
    if (!parent) return
    parent.children.splice(parent.children.indexOf(child), 1)
    child.parent = null
}

const renderer = createRenderer({
    createElement: tag => ({ ...node(), tag }),
    createText: node,
    createComment: () => node(),
    setText: (child, value) => { child.text = value },
    setElementText: (element, value) => { element.text = value },
    parentNode: child => child.parent,
    nextSibling: child => child.parent?.children[child.parent.children.indexOf(child) + 1] ?? null,
    insert(child, parent, anchor) {
        remove(child)
        const index = anchor ? parent.children.indexOf(anchor) : parent.children.length
        parent.children.splice(index, 0, child)
        child.parent = parent
    },
    remove,
    patchProp() {},
})

function text(element) {
    return element.text + element.children.map(text).join('')
}

const label = ref('first')
const slot = ref('A')
const count = ref(0)
let mounts = 0
const StatefulChild = defineComponent({
    props: { label: String },
    setup(props) {
        mounts++
        return () => h('button', props.label + count.value)
    },
})
const child = defineOvsComponent(props => h('span', [
    defineReactiveExpression(() => props.label ?? 'absent'),
    defineReactiveExpression(() => props.children),
    defineReactiveExpression(() => h(StatefulChild, { label: props.label ?? 'absent' })),
]))
const app = renderer.createApp({
    render() {
        const props = label.value === null ? {} : { label: label.value }
        return child(props, [slot.value])
    },
})
const root = node()
app.mount(root)
const button = root.children[0].children.find(child => child.tag === 'button')
assert.ok(button, 'reactive child renders a button')
assert.equal(text(root), 'firstAfirst0')
count.value++
await nextTick()
assert.equal(text(root), 'firstAfirst1')
label.value = 'second'
slot.value = 'B'
await nextTick()
assert.equal(text(root), 'secondBsecond1')
assert.equal(mounts, 1, 'updating parent inputs preserves the child instance')
assert.ok(root.children[0].children.includes(button), 'updating parent inputs preserves the button')
label.value = null
await nextTick()
assert.equal(text(root), 'absentBabsent1')
label.value = 'added'
await nextTick()
assert.equal(text(root), 'addedBadded1')
assert.equal(mounts, 1)
app.unmount()
