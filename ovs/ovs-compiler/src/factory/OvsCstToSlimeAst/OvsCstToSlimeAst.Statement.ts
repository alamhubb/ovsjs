import { normalizeGeneratedAst } from "cssts-compiler"
import { com_subhuti_struct_SubhutiCst as GeneratedCst } from "@qin/generated-qin-parser-ts/SubhutiCst"
import { OvsCstToSlimeAstProperty } from "./OvsCstToSlimeAst.Property"
import { checkCstName } from "../OvsCstToSlimeAstUtils"
import { cstChildrenOf, cstLocOf, cstNameOf, cstValueOf, isCstNamed, type OvsCst } from "./cst-utils"

/**
 * OVS 语句转换层
 * 
 * 负责转换各种语句类型：
 * - createStatementListAst: 语句列表转换
 * - createStatementListItemAst: 语句项转换
 * - createExpressionStatementAst: 表达式语句转换
 * - createPrimaryExpressionAst: 主表达式转换（支持OvsRenderFunction）
 */
export abstract class OvsCstToSlimeAstStatement extends OvsCstToSlimeAstProperty {
    protected renderControlFlowDepth = 0
    private protectedRenderDepth = 0

    // 需要从主类访问的状态变量（声明为abstract）
    // 需要从主类访问的抽象方法
    protected abstract createOvsRenderDomViewDeclarationAst(cst: OvsCst, topLevel?: boolean, immediate?: boolean): any
    protected abstract findOvsRenderFunction(cst: OvsCst): boolean
    protected abstract isSideEffectExpression(expr: any): boolean
    protected abstract needsReactiveWrap(stmt: any): boolean
    protected abstract wrapStatementWithReactiveExpression(stmt: any, _unused?: any, loc?: any): any
    protected abstract enterNoRenderBlock(): void
    protected abstract leaveNoRenderBlock(): void
    protected abstract isInsideOvsRenderDomView(): boolean
    protected abstract isInsideNoRenderBlock(): boolean
    protected abstract shouldWrapRenderContext(): boolean

    private readCstName(cst: OvsCst | undefined): string | undefined {
        return cstNameOf(cst)
    }

    private readCstChildren(cst: OvsCst | undefined): OvsCst[] {
        return cstChildrenOf(cst)
    }

    private hasCstName(cst: OvsCst | undefined, name: string): boolean {
        return isCstNamed(cst, name)
    }

    private findFirstCst(cst: OvsCst | undefined, name: string): OvsCst | undefined {
        if (cst === null || cst === undefined) return undefined
        if (this.readCstName(cst) === name) return cst
        for (const child of this.readCstChildren(cst)) {
            const found = this.findFirstCst(child, name)
            if (found !== null && found !== undefined) return found
        }
        return undefined
    }

    // ==================== 语句转换方法 ====================

    /**
     * 重写 createExpressionAst 处理
     * 
     * 添加对 OvsRenderFunction 的支持
     */
    private isExpressionCstName(name: string | undefined): boolean {
        return name === 'Expression'
            || name === 'AssignmentExpression'
            || name === 'ConditionalExpression'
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
            || name === 'IdentifierReference'
            || name === 'Literal'
            || name === 'ParenthesizedExpression'
            || name === 'OvsRenderFunction'
    }

    private blockFromStatements(statements: any[], loc: any): any {
        return this.createBlockStatementNode(statements, loc) as any
    }

    private createControlFlowBodyAst(cst: OvsCst): any {
        const name = this.readCstName(cst)
        if (name === 'Block' || name === 'BlockStatement' || name === 'StatementList'
            || name === 'Statement' || name === 'IfStatementBody') {
            const children = this.readCstChildren(cst)
            const items: any[] = []
            for (const child of children) {
                const childName = this.readCstName(child)
                if (childName === 'LBrace' || childName === 'RBrace') continue
                if (childName === 'StatementList') {
                    items.push(...this.createStatementListAst(child))
                } else if (childName === 'Block' || childName === 'BlockStatement' || childName === 'Statement') {
                    items.push(this.createControlFlowBodyAst(child))
                } else {
                    items.push(...this.createStatementListItemAst(child))
                }
            }
            if (items.length === 1 && (name === 'Statement' || name === 'IfStatementBody'
                || (name === 'BlockStatement' && this.hasCstName(children[0], 'Block')))) {
                return items[0]
            }
            return this.blockFromStatements(items, cstLocOf(cst))
        }
        const statements = this.createStatementListItemAst(cst)
        return statements.length === 1 ? statements[0] : this.blockFromStatements(statements, cstLocOf(cst))
    }

    private replaceSwitchConsequents(cst: OvsCst, statement: any): void {
        const consequents: any[][] = []
        const collect = (container: OvsCst) => {
            let current: any[] | undefined
            let afterColon = false
            for (const part of this.readCstChildren(container)) {
                switch (this.readCstName(part)) {
                    case 'CaseBlock':
                    case 'CaseClauses':
                    case 'CaseClause':
                    case 'DefaultClause':
                        collect(part)
                        break
                    case 'Case':
                    case 'Default':
                        current = []
                        consequents.push(current)
                        afterColon = false
                        break
                    case 'Colon':
                        afterColon = true
                        break
                    case 'RBrace':
                        break
                    case 'StatementList':
                        if (current && afterColon) current.push(...this.createStatementListAst(part))
                        break
                    default:
                        if (current && afterColon) current.push(this.createControlFlowBodyAst(part))
                }
            }
        }
        collect(cst)
        if (consequents.length !== statement.cases.length) throw new Error('OVS switch CST and AST case counts differ')
        statement.cases.forEach((clause, index) => {
            clause.consequent = consequents[index].map(item => normalizeGeneratedAst(item))
        })
    }

    private replaceTryBlocks(cst: OvsCst, statement: any): void {
        const findBlock = (node: OvsCst) => this.readCstChildren(node).find(part => this.hasCstName(part, 'Block'))
        for (const part of this.readCstChildren(cst)) {
            switch (this.readCstName(part)) {
                case 'Block':
                    this.protectedRenderDepth++
                    try {
                        statement.block = this.createControlFlowBodyAst(part)
                    } finally {
                        this.protectedRenderDepth--
                    }
                    break
                case 'Catch': {
                    const block = findBlock(part)
                    if (block === undefined || !statement.handler) throw new Error('Invalid OVS catch clause')
                    statement.handler.body = this.createControlFlowBodyAst(block)
                    break
                }
                case 'Finally': {
                    const block = findBlock(part)
                    if (block === undefined) throw new Error('Invalid OVS finally clause')
                    statement.finalizer = this.createControlFlowBodyAst(block)
                    break
                }
            }
        }
    }

    private createIfBodyStatementAst(cst: OvsCst | undefined): any | null {
        if (cst === null || cst === undefined) return null
        const name: string = this.readCstName(cst) as string
        if (name === null || name === undefined || name.length === 0) return null

        if (name === 'IfStatementBody' || name === 'Block' || name === 'BlockStatement') {
            return this.createControlFlowBodyAst(cst)
        }

        if (name === 'Statement' || name === 'StatementListItem' || name === 'Declaration' || name === 'OvsRenderStatement'
            || name === 'ExpressionStatement' || name === 'ReturnStatement' || name === 'IfStatement'
            || name === 'VariableStatement' || name === 'LexicalDeclaration' || name === 'VariableDeclaration') {
            const statements: any[] = this.createStatementListItemAst(cst)
            if (statements.length === 0) return null
            return statements.length === 1 ? statements[0] : this.blockFromStatements(statements, cstLocOf(cst))
        }

        return null
    }

    createExpressionAst(cst: OvsCst): any {
        const existingAstType = this.readAstType(cst as any)
        if (existingAstType !== null && existingAstType !== undefined && existingAstType.length > 0) {
            return normalizeGeneratedAst(cst as any)
        }

        const astName = this.readCstName(cst)
        let left
        if (astName === 'OvsRenderFunction') {
            left = this.createOvsRenderDomViewDeclarationAst(cst)
        } else if (astName === 'ObjectLiteral') {
            left = (this as any).createObjectPropsAst(cst)
        } else {
            left = super.createExpressionAst(cst)
        }
        return left
    }

    override createExtensionExpressionAst(cst: OvsCst): any {
        if (this.hasCstName(cst, 'OvsRenderFunction')) {
            return this.createOvsRenderDomViewDeclarationAst(cst)
        }
        return super.createExtensionExpressionAst(cst)
    }

    createReturnStatementAst(cst: OvsCst): any {
        const render = this.findFirstCst(cst, 'OvsRenderFunction')
        if (render !== null && render !== undefined) {
            return this.createReturnStatementNode(
                this.createOvsRenderDomViewDeclarationAst(render)
            ) as any
        }
        return super.createReturnStatementAst(cst)
    }

    /**
     * Override: 处理 StatementList，支持 NoRenderBlock
     */
    createIfStatementAst(cst: OvsCst): any {
        let test: any | null = null
        let consequent: any | null = null
        let alternate: any | null = null
        let sawElse = false

        const children: OvsCst[] = this.readCstChildren(cst)
        for (let index = 0; index < children.length; index++) {
            const child = children[index]
            const name: string = this.readCstName(child) as string
            const value: string = cstValueOf(child) as string
            if (name === 'Else' || value === 'else') {
                sawElse = true
                continue
            }
            if (test === null && this.isExpressionCstName(name)) {
                test = normalizeGeneratedAst(this.createExpressionAst(child) as any) as any
                continue
            }
            const body = this.createIfBodyStatementAst(child)
            if (body === null || body === undefined) continue
            if (!sawElse && consequent === null) {
                consequent = body
            } else if (sawElse && alternate === null) {
                alternate = body
            }
        }

        if (test === null) {
            throw new Error('IfStatement has no test expression')
        }

        return normalizeGeneratedAst({
            type: 'IfStatement',
            test,
            consequent: consequent === null ? this.blockFromStatements([], undefined) : consequent,
            alternate,
            loc: null
        } as any) as any
    }

    createStatementListAst(cst: OvsCst): any[] {
        checkCstName(cst, 'StatementList')

        const statements: any[] = []

        const children = this.readCstChildren(cst)
        if (children.length === 0) return statements

        for (const child of children) {
            // StatementListItem 包裹了 Statement 或 Declaration
            const stmts = this.createStatementListItemAst(child)

            // 展开数组
            if (stmts.length > 0) {
                for (let index = 0; index < stmts.length; index++) {
                    statements.push(stmts[index])
                }
            }
        }

        return statements
    }

    /**
     * Override: 处理 StatementListItem，支持 OvsRenderStatement 和 NoRenderBlock
     */
    createStatementListItemAst(cst: GeneratedCst): any[] {
        const name: string = this.readCstName(cst) as string
        const children: OvsCst[] = this.readCstChildren(cst)
        if (name === 'NoRenderBlock') {
            const innerList = children.find(child => this.hasCstName(child, 'StatementList'))
            if (innerList === undefined) return []
            this.enterNoRenderBlock()
            try {
                return [this.blockFromStatements(this.createStatementListAst(innerList), cstLocOf(cst))]
            } finally {
                this.leaveNoRenderBlock()
            }
        }
        const isWrapper = name === 'ModuleItem' || name === 'StatementListItem' || name === 'Statement'
            || name === 'BreakableStatement' || name === 'IterationStatement' || name === 'LabelledItem'
        const isStatementNode = name === 'Statement'
        let hasOvsStatementChild = false
        for (let index = 0; index < children.length; index++) {
            const child = children[index]
            if (this.hasCstName(child, 'OvsRenderStatement') || this.hasCstName(child, 'NoRenderBlock')) {
                hasOvsStatementChild = true
                break
            }
        }
        const isOvsStatementWrapper = name === 'Statement' && hasOvsStatementChild
        const isDirectStatementListItemChild = name === 'Declaration'
            || name === 'HoistableDeclaration'
            || name === 'OvsViewDeclaration'
            || name === 'ClassDeclaration'
            || name === 'VariableStatement'
            || name === 'LexicalDeclaration'
            || name === 'VariableDeclaration'
            || name === 'OvsRenderStatement'
            || name === 'ReturnStatement'
            || name === 'ExpressionStatement'
            || name === 'BlockStatement'
            || name === 'IfStatement'
            || name === 'DoWhileStatement'
            || name === 'WhileStatement'
            || name === 'ForStatement'
            || name === 'ForInOfStatement'
            || name === 'ContinueStatement'
            || name === 'BreakStatement'
            || name === 'WithStatement'
            || name === 'ThrowStatement'
            || name === 'TryStatement'
            || name === 'DebuggerStatement'
            || name === 'LabelledStatement'
            || name === 'SwitchStatement'
        if (!isWrapper && !isStatementNode && !isDirectStatementListItemChild) {
            checkCstName(cst, 'StatementListItem')
        }

        if (children.length === 0 && !isDirectStatementListItemChild && !isOvsStatementWrapper) {
            return []
        }

        if (isWrapper || isOvsStatementWrapper) {
            const collected: any[] = []
            for (let index = 0; index < children.length; index++) {
                const child = children[index]
                const result = this.createStatementListItemAst(child)
                for (let resultIndex = 0; resultIndex < result.length; resultIndex++) {
                    collected.push(result[resultIndex])
                }
            }
            return this.wrapRenderContextStatements(collected, cstLocOf(cst))
        }

        const child = cst

        if (this.hasCstName(child, 'OvsRenderStatement')) {
            return this.createOvsRenderStatementAst(child, cstLocOf(cst))
        }

        if (this.hasCstName(child, 'ExpressionStatement')) {
            return [this.createExpressionStatementAst(child)]
        }

        if (this.hasCstName(child, 'ReturnStatement')) {
            return [this.createReturnStatementAst(child)]
        }

        if (this.hasCstName(child, 'IfStatement')) {
            if (!this.isInsideOvsRenderDomView()) return [this.createIfStatementAst(child)]
            let conditional: any
            this.renderControlFlowDepth++
            try {
                conditional = this.createIfStatementAst(child)
            } finally {
                this.renderControlFlowDepth--
            }
            return this.wrapRenderContextStatements([conditional], cstLocOf(cst))
        }

        if (this.hasCstName(child, 'VariableStatement') || this.hasCstName(child, 'LexicalDeclaration') || this.hasCstName(child, 'VariableDeclaration')) {
            return [this.wrapRenderContextStatement((this as any).createVariableDeclarationAst(child), cstLocOf(cst))]
        }

        const classDeclaration = name === 'ClassDeclaration' ? child
            : name === 'Declaration' ? children.find(item => this.hasCstName(item, 'ClassDeclaration')) : undefined
        if (classDeclaration !== undefined) {
            return [(this as any).createClassDeclarationAst(classDeclaration)]
        }

        if (name === 'Declaration' || name === 'HoistableDeclaration' || name === 'OvsViewDeclaration') {
            const declaration = (this as any).createDeclarationAst(child)
            return declaration !== null && declaration !== undefined
                ? [this.wrapRenderContextStatement(declaration, cstLocOf(cst))]
                : []
        }

        // 正常处理（调用父类）
        const baseResult = super.createStatementListItemAst(cst)
        const stmts = baseResult == null ? [] : Array.isArray(baseResult) ? baseResult : [baseResult]

        const isLoop = name === 'DoWhileStatement' || name === 'WhileStatement'
            || name === 'ForStatement' || name === 'ForInOfStatement'
        const isLabelled = name === 'LabelledStatement'
        if (this.isInsideOvsRenderDomView() && (isLoop || isLabelled || name === 'SwitchStatement' || name === 'TryStatement')) {
            if (stmts.length !== 1) throw new Error(`Invalid OVS control flow CST: ${name}`)
            const statement = normalizeGeneratedAst(stmts[0])
            this.renderControlFlowDepth++
            try {
                if (name === 'SwitchStatement') {
                    this.replaceSwitchConsequents(cst, statement)
                } else if (name === 'TryStatement') {
                    this.replaceTryBlocks(cst, statement)
                } else {
                    const bodyName = isLabelled ? 'LabelledItem' : 'Statement'
                    const body = children.find(part => this.hasCstName(part, bodyName))
                    if (body === undefined) throw new Error(`Missing OVS control flow body: ${name}`)
                    statement.body = this.createControlFlowBodyAst(body)
                }
            } finally {
                this.renderControlFlowDepth--
            }
        }

        // 在渲染上下文中（div {} 内且非 #{} 内），对控制流语句进行响应式包裹
        return this.wrapRenderContextStatements(stmts, cstLocOf(cst))
    }

    private wrapRenderContextStatements(stmts: any[], loc: any): any[] {
        if (!this.shouldWrapRenderContext()) {
            return stmts
        }
        const wrapped: any[] = []
        for (let index = 0; index < stmts.length; index++) {
            wrapped.push(this.wrapRenderContextStatement(stmts[index], loc))
        }
        return wrapped
    }

    private wrapRenderContextStatement(stmt: any, loc: any): any {
        if (this.shouldWrapRenderContext() && this.renderControlFlowDepth === 0 && this.needsReactiveWrap(stmt)) {
            return this.wrapStatementWithReactiveExpression(stmt, null, loc)
        }
        return stmt
    }

    private createOvsRenderStatementAst(statementChild: OvsCst, loc: any): any[] {
        const expr = this.createOvsRenderDomViewDeclarationAst(statementChild, false, this.protectedRenderDepth > 0)

        if (this.isInsideOvsRenderDomView()) {
            const pushCall = this.createCallExpressionNode(
                this.createMemberExpressionNode(
                    this.createIdentifierNode('children'),
                    this.createDotToken(loc),
                    this.createIdentifierNode('push'),
                    loc
                ),
                this.createCallArguments([expr]),
                loc
            )
            return [this.createExpressionStatementNode(pushCall, loc) as any]
        }

        return [this.createExpressionStatementNode(expr, loc) as any]
    }

    /**
     * 重写 PrimaryExpression 处理
     *
     * 添加对 OvsRenderFunction 的支持
     * OvsRenderFunction 在 OvsParser 中被放在 PrimaryExpression 层级
     */
    createPrimaryExpressionAst(cst: OvsCst): any {
        const existingAstType = this.readAstType(cst as any)
        if (existingAstType !== null && existingAstType !== undefined && existingAstType.length > 0) {
            return normalizeGeneratedAst(cst as any)
        }

        const first = this.readCstChildren(cst)[0]

        // 处理 OvsRenderFunction
        if (this.hasCstName(first, 'OvsRenderFunction')) {
            return this.createOvsRenderDomViewDeclarationAst(first)
        }

        // 其他情况调用父类处理
        return super.createPrimaryExpressionAst(cst)
    }

    private expressionStatementExpressionCst(cst: OvsCst): OvsCst {
        let current = cst
        let children = this.readCstChildren(current)

        while (this.hasCstName(current, 'ExpressionStatement') && children.length === 1 && this.hasCstName(children[0], 'ExpressionStatement')) {
            current = children[0]
            children = this.readCstChildren(current)
        }

        let expression: OvsCst | undefined = undefined
        for (let index = 0; index < children.length; index++) {
            const child = children[index]
            if (this.hasCstName(child, 'Expression')) {
                expression = child
                break
            }
        }
        if (expression === null || expression === undefined) {
            for (let index = 0; index < children.length; index++) {
                const child = children[index]
                const name = this.readCstName(child)
                if (name !== 'Semicolon' && name !== 'SemicolonASI') {
                    expression = child
                    break
                }
            }
        }
        if (expression === null || expression === undefined) {
            throw new Error('ExpressionStatement has no expression')
        }
        return expression
    }

    /**
     * 重写 ExpressionStatement 处理
     *
     * 核心逻辑（新版本）：
     * - 优先级：OvsRenderFunction > noRenderDepth > ovsRenderDomViewDepth
     * - OvsRenderFunction（p {}）：永远渲染（优先级最高）
     * - 在 #{} 内（noRenderDepth > 0）：不渲染（除非是 OvsRenderFunction）
     * - 在 div {} 内（ovsRenderDomViewDepth > 0）：渲染
     * - 其他：保持原样（不渲染）
     */
    createExpressionStatementAst(cst: OvsCst): any {
        const exprCst = this.expressionStatementExpressionCst(cst)

        // 检查是否包含 OvsRenderFunction（递归查找）
        const isOvsRenderFunction = this.findOvsRenderFunction(exprCst)

        const expr: any = normalizeGeneratedAst(this.createExpressionFromCstOrAst(exprCst) as any)

        // 判断逻辑
        if (this.isInsideOvsRenderDomView()) {
            // 在 div {} 内

            // 1. OvsRenderFunction → 永远渲染（优先级最高）
            if (isOvsRenderFunction) {
                return this.createRenderExpressionStatement(expr, cstLocOf(cst))
            }

            // 2. 在 #{} 内 → 不渲染，保持原样
            if (this.isInsideNoRenderBlock()) {
                return this.createExpressionStatementNode(expr, cstLocOf(cst)) as any
            }

            // 3. 副作用表达式（赋值、更新、delete）→ 不渲染
            if (this.isSideEffectExpression(expr)) {
                return this.createExpressionStatementNode(expr, cstLocOf(cst)) as any
            }

            // 4. 求值表达式 → 渲染
            return this.createRenderExpressionStatement(expr, cstLocOf(cst))
        }

        // 不在 div {} 内 → 保持原样
        return this.createExpressionStatementNode(expr, cstLocOf(cst)) as any
    }

    /**
     * 创建渲染表达式语句
     * 
     * 优化：静态Literal不需要defineReactiveExpression包裹
     * - 静态表达式：children.push(expr)
     * - 动态表达式：children.push(defineReactiveExpression(() => expr))
     */
    private createRenderExpressionStatement(expr: any, loc: any): any {
        // 优化：Literal 是静态的，不需要响应式包裹
        // 动态表达式：使用响应式包裹
        return this.createReactivePushStatement(expr, loc)
    }

    /**
     * 创建简单的 children.push(expr) 语句（无响应式包裹）
     */
}
