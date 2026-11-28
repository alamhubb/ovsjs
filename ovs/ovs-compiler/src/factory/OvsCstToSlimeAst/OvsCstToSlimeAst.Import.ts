import { com_slime_parser_cstToAst_SlimeAstCreateUtils as GeneratedSlimeAstCreateUtils } from "@qin/generated-qin-parser-ts/SlimeAstCreateUtils"
import { com_slime_ast_nodes_misc_ImportSpecifier as GeneratedSlimeImportSpecifier } from "@qin/generated-qin-parser-ts/com/slime/ast/nodes/misc/ImportSpecifier"
import { cstChildrenOf, cstValueOf, type OvsCst } from "./cst-utils"
import { OvsCstToSlimeAstStatement } from "./OvsCstToSlimeAst.Statement"

/**
 * OVS 导入管理层
 * 
 * 负责处理导入相关逻辑：
 * - processTopLevelAndImports: 处理顶层表达式和自动导入
 * - ensureRequiredImports: 确保必要的导入
 * - wrapAsDefineOvsComponent: 包装成组件导出
 */
export abstract class OvsCstToSlimeAstImport extends OvsCstToSlimeAstStatement {

    // 需要从主类访问的状态变量
    protected usesOvsSyntax(): boolean {
        return true
    }

    // ==================== 导入管理方法 ====================

    private createNamedImportSpecifierItem(name: string): any {
        const imported = GeneratedSlimeAstCreateUtils.createIdentifier(name, null)
        const local = GeneratedSlimeAstCreateUtils.createIdentifier(name, null)
        return new GeneratedSlimeImportSpecifier(imported, local, null)
    }

    private createStringLiteralNode(value: string): any {
        return GeneratedSlimeAstCreateUtils.createStringLiteral(value, null, JSON.stringify(value))
    }

    /**
     * 处理顶层表达式和自动导入
     * 
     * 职责分离：
     * 1. ensureRequiredImports - 自动添加导入（不改变语句顺序）
     * 2. wrapAsDefineOvsComponent - 按源码顺序包装成组件
     * 
     * 只有在需要包装时才会重排序，避免普通 JS 代码被错误重排
     */
    protected processTopLevelAndImports(body: any[], root: OvsCst): any[] {
        // 如果没有使用 OVS 语法，直接返回原始 body，保持语句顺序不变
        if (!this.usesOvsSyntax()) {
            return body
        }

        // 1. 自动添加导入（不改变其他语句顺序）
        body = this.ensureRequiredImports(body)

        // 2. 如果需要包装，才做包装
        if (this.shouldWrapAsComponent(body)) {
            body = this.wrapAsDefineOvsComponent(body, root)
        }

        return body
    }

    /**
     * 检查是否需要包装成 defineOvsComponent
     * 
     * 条件：
     * - 使用了 OVS 语法（hasOvsSyntax = true）
     * - 没有任何 export 语句
     * - 有顶层表达式语句
     */
    private shouldWrapAsComponent(body: any[]): boolean {
        let hasAnyExport = false
        let hasTopLevelExpression = false

        for (const stmt of body) {
            const type = this.readAstType(stmt)
            if (type === 'ExportDefaultDeclaration' ||
                type === 'ExportNamedDeclaration') {
                hasAnyExport = true
                break
            }
            if (type === 'ExpressionStatement') {
                hasTopLevelExpression = true
            }
        }

        return !hasAnyExport && hasTopLevelExpression
    }

    /**
     * 自动添加必要的导入语句
     * 
     * 检查 body 中是否使用了 $OvsHtmlTag、defineOvsComponent 等，
     * 如果使用了但没有导入，则在 body 开头添加导入语句。
     * 
     * 注意：只在 body 开头插入导入，不改变其他语句的顺序
     */
    private ensureRequiredImports(body: any[]): any[] {
        // 提取现有的 imports
        let imports: any[] = []
        const nonImports: any[] = []

        for (const stmt of body) {
            if (this.readAstType(stmt) === 'ImportDeclaration') {
                imports.push(stmt as any)
            } else {
                nonImports.push(stmt)
            }
        }

        // 检查并添加必要的导入
        imports = this.ensureOvsHtmlTagImport(imports)
        imports = this.ensureDefineOvsComponentImport(imports)

        // 返回：imports 在前，其他语句保持原顺序
        const result: any[] = []
        for (let index = 0; index < imports.length; index++) {
            result.push(imports[index] as any)
        }
        for (let index = 0; index < nonImports.length; index++) {
            result.push(nonImports[index])
        }
        return result
    }

    private wrapAsDefineOvsComponent(body: any[], root: OvsCst): any[] {
        const imports: any[] = []
        const blockBody: any[] = []
        const tail: any[] = []
        let results: string | undefined
        for (const statement of body) {
            const type = this.readAstType(statement)
            if (type === 'ImportDeclaration') {
                imports.push(statement)
                continue
            }
            if (type === 'ExpressionStatement') {
                const expression = this.readAstField(statement, 'expression')
                if (!this.isSideEffectExpression(expression)) {
                    if (results === undefined) tail.push(expression)
                    else {
                        const push = this.createMemberExpressionNode(
                            this.createIdentifierNode(results), undefined, this.createIdentifierNode('push')
                        )
                        blockBody.push(this.createExpressionStatementNode(
                            this.createCallExpressionNode(push, this.createCallArguments([expression]))
                        ))
                    }
                    continue
                }
            }
            if (tail.length > 0) {
                results = this.rootRenderResultsName(root)
                blockBody.push(this.createConstDeclaration(results, this.createArrayExpressionNode(tail)))
                tail.length = 0
            }
            blockBody.push(statement)
        }
        const rendered = results !== undefined ? this.createIdentifierNode(results)
            : tail.length === 1 ? tail[0] : this.createArrayExpressionNode(tail)
        blockBody.push(this.createReturnStatementNode(rendered))
        const blockStatement = this.createBlockStatementNode(blockBody)
        const arrowFunction = this.createArrowFunctionExpressionAst(
            [this.createIdentifierNode('props')],
            blockStatement,
            false,
            false,
            null
        )
        const defineOvsCall = this.createCallExpressionNode(
            this.createIdentifierNode('defineOvsComponent'),
            this.createCallArguments([arrowFunction])
        )

        // 重排序：imports 在前，然后是 export default
        const result: any[] = []
        for (let index = 0; index < imports.length; index++) {
            result.push(imports[index] as any)
        }
        result.push({
                type: 'ExportDefaultDeclaration',
                declaration: defineOvsCall
            } as any)
        return result
    }

    private rootRenderResultsName(root: OvsCst): string {
        const names = new Set<string>()
        const pending = [root]
        while (pending.length > 0) {
            const node = pending.pop()
            const value = cstValueOf(node)
            if (value !== undefined && (value.includes('\\') || value.startsWith('__ovsRootChildren'))) {
                names.add(value.replace(/\\u(?:\{([\da-f]+)\}|([\da-f]{4}))/gi,
                    (raw, extended, basic) => {
                        const codePoint = Number.parseInt(extended ?? basic, 16)
                        return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : raw
                    }))
            }
            pending.push(...cstChildrenOf(node))
        }
        let name = '__ovsRootChildren'
        for (let suffix = 1; names.has(name); suffix++) name = '__ovsRootChildren' + suffix
        return name
    }

    /**
     * 确保有 $OvsHtmlTag 导入
     */
    private ensureOvsHtmlTagImport(imports: any[]): any[] {
        return [{
            type: 'ImportDeclaration',
            specifiers: [
                this.createNamedImportSpecifierItem('$OvsHtmlTag'),
                this.createNamedImportSpecifierItem('defineOvsComponent'),
                this.createNamedImportSpecifierItem('defineReactiveExpression')
            ],
            source: this.createStringLiteralNode('ovsjs')
        }, ...imports]
    }

    /**
     * 确保有 defineOvsComponent 和 defineReactiveExpression 导入
     */
    private ensureDefineOvsComponentImport(imports: any[]): any[] {
        return imports
    }
}
