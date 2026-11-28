import { normalizeGeneratedAst } from "cssts-compiler"
import { com_slime_parser_cstToAst_SlimeAstCreateUtils as GeneratedSlimeAstCreateUtils } from "@qin/generated-qin-parser-ts/SlimeAstCreateUtils"
import { com_slime_parser_cstToAst_SlimeCstToAstUtils as GeneratedSlimeCstToAstUtils } from "@qin/generated-qin-parser-ts/SlimeCstToAstUtils"
import { OvsCstToSlimeAstView } from "./OvsCstToSlimeAst.View"
import { cstChildrenOf, cstLocOf, cstNameOf, cstValueOf, type OvsCst } from "./cst-utils"

export abstract class OvsCstToSlimeAstProperty extends OvsCstToSlimeAstView {
    private standardSlimeTransformer: any

    createObjectLiteralAst(cst: OvsCst): any {
        return this.createObjectPropsAst(cst)
    }

    protected createOvsArgumentsAst(cst: OvsCst): any {
        const children: OvsCst[] = cstChildrenOf(cst)
        const properties: any[] = []
        let propListCst: OvsCst | undefined = undefined
        for (let index = 0; index < children.length; index++) {
            const child = children[index]
            const childName: string = cstNameOf(child) as string
            if (childName === 'OvsPropertyDefinitionList') {
                propListCst = child
                break
            }
        }
        if (propListCst !== null && propListCst !== undefined) {
            const propDefs: OvsCst[] = []
            const propChildren: OvsCst[] = cstChildrenOf(propListCst)
            for (let index = 0; index < propChildren.length; index++) {
                const child = propChildren[index]
                const childName: string = cstNameOf(child) as string
                if (childName === 'OvsPropertyDefinition') {
                    propDefs.push(child)
                }
            }

            for (let i = 0; i < propDefs.length; i++) {
                const prop = this.createOvsPropertyDefinitionAst(propDefs[i])
                if (prop !== null && prop !== undefined) {
                    properties.push(
                        this.createObjectPropertyItemNode(
                            prop,
                            i < propDefs.length - 1 ? this.createCommaToken() : undefined
                        )
                    )
                }
            }
        }

        return this.createObjectExpressionNode(properties)
    }

    protected createOvsPropertyDefinitionAst(cst: OvsCst): any {
        const children: OvsCst[] = cstChildrenOf(cst)
        if (children.length === 0) return null

        const firstChild = children[0]
        const firstChildName: string = cstNameOf(firstChild) as string
        const firstChildValue: string = cstValueOf(firstChild) as string
        if (firstChildName === 'SpreadElement') {
            return this.createOvsPropertyDefinitionAst(firstChild)
        }
        if (firstChildName === 'Ellipsis' || firstChildValue === '...') {
            let exprCst: OvsCst | undefined = undefined
            for (let index = 0; index < children.length; index++) {
                const child = children[index]
                const childName: string = cstNameOf(child) as string
                const childValue: string = cstValueOf(child) as string
                if (childName !== 'Ellipsis' && childValue !== '...') {
                    exprCst = child
                    break
                }
            }
            if (exprCst === null || exprCst === undefined) return null
            const argument = this.createExpressionFromCstOrAst(exprCst)
            return this.createSpreadElementNode(argument, cst)
        }

        if (firstChildName === 'MethodDefinition') {
            if (this.standardSlimeTransformer === null || this.standardSlimeTransformer === undefined) {
                this.standardSlimeTransformer = new GeneratedSlimeCstToAstUtils()
            }
            const methodDefinition: any = this.standardSlimeTransformer.createMethodDefinitionAst(firstChild, false)
            const isAccessor = methodDefinition.kind() === 'get' || methodDefinition.kind() === 'set'
            return normalizeGeneratedAst(GeneratedSlimeAstCreateUtils.createProperty(
                methodDefinition.key(),
                methodDefinition.value(),
                isAccessor ? methodDefinition.kind() : 'init',
                methodDefinition.computed(),
                false,
                !isAccessor,
                cstLocOf(cst) ?? null
            ) as any)
        }

        let propertyNameCst: OvsCst | undefined = undefined
        let assignIndex = -1
        for (let index = 0; index < children.length; index++) {
            const child = children[index]
            const childName: string = cstNameOf(child) as string
            const childValue: string = cstValueOf(child) as string
            if (childName === 'PropertyName') {
                propertyNameCst = child
            }
            if (
                assignIndex === -1 &&
                (childValue === '=' ||
                    childValue === ':' ||
                    childName === 'Assign' ||
                    childName === 'Colon')
            ) {
                assignIndex = index
            }
        }

        if (propertyNameCst !== null && propertyNameCst !== undefined && assignIndex !== -1) {
            const key = this.createPropertyNameAst(propertyNameCst)
            let valueCst: OvsCst | undefined = undefined
            for (let index = 0; index < children.length; index++) {
                if (index > assignIndex) {
                    valueCst = children[index]
                    break
                }
            }
            if (valueCst === null || valueCst === undefined) return null

            const value = this.createExpressionFromCstOrAst(valueCst)

            const computed = cstChildrenOf(propertyNameCst)
                .some(child => cstNameOf(child) === 'ComputedPropertyName')
            const prop = this.createPropertyNode(key, value, cstLocOf(cst), false, computed)
            return prop
        }

        let idRefCst: OvsCst | undefined = undefined
        for (let index = 0; index < children.length; index++) {
            const child = children[index]
            const childName: string = cstNameOf(child) as string
            if (childName === 'IdentifierReference') {
                idRefCst = child
                break
            }
        }
        if (idRefCst !== null && idRefCst !== undefined) {
            const id = this.createIdentifierReferenceNode(idRefCst)
            const prop = this.createPropertyNode(id, id, undefined, true)
            return prop
        }

        return null
    }

    private createPropertyNode(key: any, value: any, loc?: any, shorthand = false, computed = false): any {
        return normalizeGeneratedAst(GeneratedSlimeAstCreateUtils.createProperty(
            normalizeGeneratedAst(key as any),
            normalizeGeneratedAst(value as any),
            'init',
            computed,
            shorthand,
            false,
            loc ?? null
        ) as any)
    }

    private createSpreadElementNode(argument: any, cst?: OvsCst): any {
        return normalizeGeneratedAst(GeneratedSlimeAstCreateUtils.createSpreadElement(
            normalizeGeneratedAst(argument as any),
            cst == null ? null : GeneratedSlimeAstCreateUtils.resolveSubhutiLocation(cst as any)
        ) as any)
    }

    private createIdentifierReferenceNode(cst: OvsCst): any {
        const name = this.identifierReferenceName(cst)
        if (name !== undefined) {
            return this.createIdentifierNode(name)
        }
        throw new Error('OVS identifier reference CST is missing a static name')
    }

    private identifierReferenceName(cst: OvsCst): string | undefined {
        const value = cstValueOf(cst)
        if (value !== undefined && value.length > 0) return value
        for (const child of cstChildrenOf(cst)) {
            const name = cstNameOf(child) === 'Identifier'
                ? this.identifierReferenceName(child)
                : cstValueOf(child)
            if (name !== undefined && name.length > 0) {
                return name
            }
        }
        return undefined
    }

    private createPropertyNameAst(cst: OvsCst): any {
        const children: OvsCst[] = cstChildrenOf(cst)
        if (children.length === 0) return null
        const child = children[0]
        const childName: string = cstNameOf(child) as string
        if (childName === 'LiteralPropertyName') {
            return this.createLiteralPropertyNameAst(child)
        }
        if (childName === 'ComputedPropertyName') {
            return this.createComputedPropertyNameAst(child)
        }
        return null
    }

    protected createObjectPropsAst(cst: OvsCst): any {
        const propDefs = this.collectPropertyDefinitions(cst)
        const properties: any[] = []
        for (let i = 0; i < propDefs.length; i++) {
            const prop = this.createOvsPropertyDefinitionAst(propDefs[i])
            if (prop !== null && prop !== undefined) {
                properties.push(
                    this.createObjectPropertyItemNode(
                        prop,
                        i < propDefs.length - 1 ? this.createCommaToken() : undefined
                    )
                )
            }
        }
        return this.createObjectExpressionNode(properties) as any
    }

    private collectPropertyDefinitions(cst: OvsCst | undefined): OvsCst[] {
        if (cst === null || cst === undefined) return []
        const name: string = cstNameOf(cst) as string
        if (name === 'PropertyDefinition') return [cst]
        const out: OvsCst[] = []
        const children: OvsCst[] = cstChildrenOf(cst)
        for (let index = 0; index < children.length; index++) {
            const childProps: OvsCst[] = this.collectPropertyDefinitions(children[index])
            for (let childIndex = 0; childIndex < childProps.length; childIndex++) {
                out.push(childProps[childIndex])
            }
        }
        return out
    }

    private createLiteralPropertyNameAst(cst: OvsCst): any {
        const children: OvsCst[] = cstChildrenOf(cst)
        if (children.length === 0) return null
        const child = children[0]
        const childName: string = cstNameOf(child) as string

        if (childName === 'StringLiteral') {
            const raw = this.literalRawValue(child)
            return this.createLiteralNode(this.unquoteStringLiteral(raw), raw, cstLocOf(child))
        }

        if (childName === 'NumericLiteral') {
            const raw = this.literalRawValue(child)
            return this.createLiteralNode(raw, raw, cstLocOf(child))
        }

        const name = this.literalRawValue(child)
        if (name.length > 0) {
            return this.createIdentifierNode(name, cstLocOf(child))
        }

        return null
    }

    private createComputedPropertyNameAst(cst: OvsCst): any {
        const children: OvsCst[] = cstChildrenOf(cst)
        let exprCst: OvsCst | undefined = undefined
        for (let index = 0; index < children.length; index++) {
            const child = children[index]
            const childName: string = cstNameOf(child) as string
            const childValue: string = cstValueOf(child) as string
            if (
                childName !== 'LBracket' &&
                childName !== 'RBracket' &&
                childValue !== '[' &&
                childValue !== ']'
            ) {
                exprCst = child
                break
            }
        }
        if (exprCst === null || exprCst === undefined) return null
        return this.createExpressionFromCstOrAst(exprCst)
    }

    private createLiteralNode(value: any, raw: string, loc?: any): any {
        const numericValue = Number(value)
        if (!Number.isNaN(numericValue) && raw.length > 0 && raw !== 'true' && raw !== 'false' && raw !== 'null') {
            return normalizeGeneratedAst(GeneratedSlimeAstCreateUtils.createNumericLiteral(numericValue, raw, loc ?? null) as any)
        }
        return normalizeGeneratedAst(GeneratedSlimeAstCreateUtils.createStringLiteral('' + value, loc ?? null, raw) as any)
    }

    protected createExpressionFromCstOrAst(value: any): any {
        const generatedAst = this.extractSingleStaticExpressionAst(value)
        if (generatedAst !== null && generatedAst !== undefined) return generatedAst
        return this.createExpressionAst(value)
    }

    private extractSingleStaticExpressionAst(value: any): any {
        const astType = this.readAstType(value)
        if (astType !== null && astType !== undefined && astType.length > 0) {
            return normalizeGeneratedAst(value as any)
        }

        const cstName: string | undefined = cstNameOf(value)
        if (cstName === 'StringLiteral') {
            const raw = this.literalRawValue(value)
            return this.createLiteralNode(this.unquoteStringLiteral(raw), raw)
        }
        if (cstName === 'NumericLiteral') {
            const raw = this.literalRawValue(value)
            return this.createLiteralNode(raw, raw)
        }
        if (cstName === 'IdentifierReference') {
            return this.createIdentifierReferenceNode(value)
        }
        if (!this.isTransparentExpressionCst(cstName)) return undefined

        const children: OvsCst[] = cstChildrenOf(value)
        // Multi-child expressions can contain operators, call suffixes, or other meaningful syntax.
        return children.length === 1 ? this.extractSingleStaticExpressionAst(children[0]) : undefined
    }

    private literalRawValue(cst: OvsCst): string {
        const direct: string | undefined = cstValueOf(cst)
        if (direct !== null && direct !== undefined && direct.length > 0) return direct
        const children: OvsCst[] = cstChildrenOf(cst)
        let value = ''
        for (let index = 0; index < children.length; index++) {
            value = value + this.literalRawValue(children[index])
        }
        return value
    }

    private unquoteStringLiteral(raw: string): string {
        if (raw.length < 2) return raw
        const first = raw.substring(0, 1)
        const last = raw.substring(raw.length - 1)
        if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
            return raw.substring(1, raw.length - 1)
        }
        return raw
    }

    private isTransparentExpressionCst(name: string | undefined): boolean {
        if (name === null || name === undefined) return false
        if (name.endsWith('Literal')) return true
        return name === 'Expression'
            || name === 'AssignmentExpression'
            || name === 'ConditionalExpression'
            || name === 'ShortCircuitExpression'
            || name === 'LogicalORExpression'
            || name === 'LogicalANDExpression'
            || name === 'BitwiseORExpression'
            || name === 'BitwiseXORExpression'
            || name === 'BitwiseANDExpression'
            || name === 'EqualityExpression'
            || name === 'RelationalExpression'
            || name === 'ShiftExpression'
            || name === 'AdditiveExpression'
            || name === 'MultiplicativeExpression'
            || name === 'ExponentiationExpression'
            || name === 'UnaryExpression'
            || name === 'UpdateExpression'
            || name === 'LeftHandSideExpression'
            || name === 'MemberExpression'
            || name === 'CallExpression'
            || name === 'NewExpression'
            || name === 'PrimaryExpression'
            || name === 'ParenthesizedExpression'
            || name === 'IdentifierName'
            || name === 'IdentifierReference'
    }
}
