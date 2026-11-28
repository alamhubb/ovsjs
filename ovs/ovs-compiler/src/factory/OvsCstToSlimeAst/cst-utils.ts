export type OvsCst = any

import { javaListToArray, normalizeGeneratedAstType, normalizeGeneratedCst, readGeneratedField } from "cssts-compiler";

function isDescriptorText(value: any): boolean {
    return typeof value === 'string' && value.startsWith('{__qin_accessor_descriptor=')
}

function toTextValue(value: any): string | undefined {
    if (value === null || value === undefined || isDescriptorText(value)) return undefined
    return '' + value
}

export function cstNameOf(cst: OvsCst | undefined): string | undefined {
    return toTextValue(cst?.getName?.())
}

export function cstValueOf(cst: OvsCst | undefined): string | undefined {
    return toTextValue(cst?.getValue?.())
}

export function toArray<T = any>(value: any): T[] {
    return javaListToArray<T>(value)
}

export function cstChildrenOf(cst: OvsCst | undefined): OvsCst[] {
    if (cst === null || cst === undefined) return []
    return toArray<OvsCst>(cst.getChildren?.()).map(child => {
        if (normalizeGeneratedAstType(readGeneratedField(child, 'type')) !== undefined) return child
        return normalizeGeneratedCst(child)
    })
}

export function cstLocOf(cst: OvsCst | undefined): any {
    return cst?.getLoc?.()
}

export function isCstNamed(cst: OvsCst | undefined, name: string): boolean {
    return cstNameOf(cst) === name
}
