import type * as vscode from 'vscode';

export type VscodeApi = typeof import('vscode');
export type TypeScriptApi = typeof import('typescript');

export interface FileSystemLike {
    existsSync(path: string): boolean;
    readFileSync?(path: string, encoding: 'utf8'): string;
    statSync?(path: string): { mtimeMs: number };
    mkdirSync?(path: string, options: { recursive: true }): unknown;
    writeFileSync?(path: string, data: string, encoding: 'utf8'): unknown;
}
export type JsonValue = string | number | boolean | null | JsonValue[] | {
    [key: string]: JsonValue;
};
export type JsonObject = { [key: string]: JsonValue };
export type MessageParams = Record<string, string | number | boolean | undefined>;

export interface VscodeTextDocumentLike {
    uri: {
        fsPath: string;
        scheme?: string;
        toString?(): string;
    };
    fileName?: string;
    languageId?: string;
    version?: number;
    lineCount?: number;
    getText?(): string;
    lineAt?(line: number): { text: string };
    offsetAt?(position: PositionLike): number;
    positionAt?(offset: number): PositionLike;
}

export interface PositionLike {
    line: number;
    character: number;
}

export interface OffsetRange {
    start: number;
    end: number;
}

export interface SourceSpan {
    start: number;
    length: number;
}

export interface RangeLocation {
    lineNumber?: number;
    columnNumber?: number;
}

export interface AttributeRecord extends RangeLocation {
    name: string;
    value: string;
    hasValue: boolean;
    nameStartOffset: number;
    valueStartOffset?: number;
    valueEndOffset?: number;
    nameRange: vscode.Range;
    valueRange?: vscode.Range;
}

export interface AttributeMetadata extends RangeLocation {
    name?: string;
    kind?: string;
    attributeName?: string;
    tagName?: string;
    src?: string;
    filePath?: string;
    dynamic?: boolean;
    implicit?: boolean;
    range: vscode.Range;
    valueRange?: RangeLocation;
    [key: string]: unknown;
}

export interface ExpressionIdentifier {
    name: string;
    relativeStart: number;
    length: number;
    range?: vscode.Range;
    lineNumber?: number;
    columnNumber?: number;
}

export interface ScopeDeclaration {
    name: string;
    target?: AttributeMetadata;
}

export interface WxmlBinding extends RangeLocation {
    expression: string;
    source?: 'text' | string;
    attributeName?: string;
    tagName?: string;
    range: vscode.Range;
    expressionStartOffset: number;
    identifiers: ExpressionIdentifier[];
    scopeNames?: string[];
    scopeDeclarations?: ScopeDeclaration[];
}

export interface ClassReference {
    name: string;
    range: vscode.Range;
}

export interface EventHandler extends RangeLocation {
    name: string;
    attributeName: string;
    tagName?: string;
    range: vscode.Range;
}

export interface SemanticTokenEntry {
    range: vscode.Range;
    tokenType: string;
}

export interface WxmlAnalysis {
    diagnostics: vscode.Diagnostic[];
    bindings: WxmlBinding[];
    localReferences: LocalReference[];
    classReferences: ClassReference[];
    eventHandlers: EventHandler[];
    imports: AttributeMetadata[];
    includes: AttributeMetadata[];
    wxsModules: AttributeMetadata[];
    templateDefinitions: AttributeMetadata[];
    templateUsages: AttributeMetadata[];
    semanticTokens: SemanticTokenEntry[];
}

export interface LocalReference {
    name: string;
    range: vscode.Range;
    target: AttributeMetadata;
}

export interface ComponentEntry extends RangeLocation {
    name: string;
    type?: string;
    range?: vscode.Range | {
        start: { line: number; character: number };
        end: { line: number; character: number };
    };
    scopeNames?: string[];
    [key: string]: unknown;
}

export interface ComponentAnalysis {
    propertyNames: string[];
    dataFieldNames: string[];
    methodNames: string[];
    formDataKeys: string[];
    propertyEntries: ComponentEntry[];
    dataEntries: ComponentEntry[];
    methodEntries: ComponentEntry[];
    formDataEntries: ComponentEntry[];
    source?: string;
}

export interface LinkingEntry extends RangeLocation {
    name: string;
    kind?: string;
    context?: string;
    expression?: string;
    originalExpression?: string;
    attributeName?: string;
    tagName?: string;
    range?: vscode.Range;
    location?: RangeLocation;
    target?: ComponentEntry;
}

export interface TemplateLinking {
    boundDataExpressions: LinkingEntry[];
    eventHandlers: LinkingEntry[];
    undeclaredData: LinkingEntry[];
    unresolved: LinkingEntry[];
}

export interface StyleAnalysis {
    diagnostics: vscode.Diagnostic[];
    lessAnalysis?: LessAnalysis;
}

export interface TemplateDocumentAnalysis {
    diagnostics: vscode.Diagnostic[];
    semanticTokens: SemanticTokenEntry[];
    wxmlAnalysis: WxmlAnalysis;
    referenceAnalysis: ReferenceAnalysis;
    resourceAnalysis: ResourceAnalysis;
    componentAnalysis: ComponentAnalysis;
    linking: TemplateLinking;
    styleAnalysis?: StyleAnalysis;
    scriptFilePath?: string;
}

export interface ResourceReference {
    offset: number;
    length: number;
    path?: string;
    filePath?: string;
    exists?: boolean;
    value?: string;
    tagName?: string;
    attributeName?: string;
    range?: vscode.Range;
    [key: string]: unknown;
}

export interface ResourceAnalysis {
    diagnostics: vscode.Diagnostic[];
    references: ResourceReference[];
    watchFiles?: string[];
}

export interface ReferenceAnalysis {
    diagnostics: vscode.Diagnostic[];
    importedTemplates?: Map<string, AttributeMetadata>;
    resolvedImports?: Array<AttributeMetadata & {
        filePath: string;
        analysis: WxmlAnalysis;
    }>;
}

export interface TemplateSymbols {
    templatePath?: string;
    scriptPath?: string;
    scriptMtimeMs?: number;
    usingComponents?: string[];
    properties?: ComponentEntry[];
    data?: ComponentEntry[];
    methods?: ComponentEntry[];
    formData?: ComponentEntry[];
}

export interface ComponentProp {
    name: string;
    kebabName?: string;
    type?: string;
    source?: string;
    detail?: string;
    builtin?: boolean;
    deprecated?: boolean;
    documentation?: string;
    snippet?: string;
    values?: Array<string | {
        name: string;
        documentation?: string;
        [key: string]: unknown;
    }>;
    [key: string]: unknown;
}

export type ComponentKind = 'native' | 'oak';

export interface ComponentEvent {
    name: string;
}

export interface ComponentGenericMetadata {
    name: string;
    defaultComponentPath?: string;
    defaultSourcePath?: string;
}

export interface ComponentMetadata {
    tagName: string;
    originalTagName?: string;
    componentKind?: ComponentKind;
    props?: ComponentProp[];
    events?: Array<string | ComponentEvent>;
    sourcePath?: string;
    componentPath?: string;
    externalClasses?: string[];
    generic?: ComponentGenericMetadata;
    componentGenerics?: ComponentGenericMetadata[];
    watchFiles?: string[];
    [key: string]: unknown;
}

export interface MetadataDocument {
    components: ComponentMetadata[];
    templates: TemplateSymbols[];
    version?: string | number;
    templatesByPath?: Map<string, TemplateSymbols>;
}

export interface LessAnalysis {
    classNames: Set<string>;
    classDefinitions?: Map<string, LessClassDefinition[]>;
    filePath?: string;
    imports?: string[];
    missing?: boolean;
    error?: unknown;
    errorMessage?: string;
    [key: string]: unknown;
}

export interface LessClassDefinition {
    filePath: string;
    line: number;
    character: number;
    declarations?: string[];
    approximate?: boolean;
}

export interface LessStoreOptions {
    fileSystem?: FileSystemLike;
    resolveAlias?: Record<string, string>;
    resolveAliasProvider?: (
        filePath: string,
        fileSystem: FileSystemLike
    ) => Record<string, string>;
    sourceProvider?: (filePath: string) => string | undefined;
}

export interface LessAnalyzeOptions extends LessStoreOptions {
    source?: string;
}

export interface LessRenderOptions {
    resolveAlias?: Record<string, string>;
}

export interface LessRenderOutput {
    css: string;
    imports?: string[];
    map?: unknown;
}

export interface LessRenderResult {
    error?: unknown;
    output?: LessRenderOutput;
}

export interface LessParseResult {
    error?: unknown;
    root?: unknown;
}

export interface WxmlDocumentOptions {
    vscode: VscodeApi;
}

export interface TemplateAnalysisOptions {
    vscode: VscodeApi;
    fileSystem?: FileSystemLike;
    lessClassStore?: {
        get(filePath: string): LessAnalysis;
        clear?(): void;
    };
    templateSymbols?: TemplateSymbols;
    provider?: 'wechat' | 'alipay';
}

export interface DebugArtifactInput {
    mapFilePath: string;
    outputFilePath: string;
    source: string;
    templateFileName: string;
    virtual: {
        code: string;
        fileName: string;
        sourceMap: {
            mappings: ReadonlyArray<{
                generatedStart: number;
                generatedLength: number;
                sourceStart: number;
                sourceLength: number;
                kind?: string;
            }>;
        };
    };
}

export interface VirtualTemplate {
    code: string;
    fileName: string;
    fallbackContextTypeName?: string;
    sourceContextTypeName?: string;
    sourceMap: {
        mappings: ReadonlyArray<{
            generatedStart: number;
            generatedLength: number;
            sourceStart: number;
            sourceLength: number;
            kind?: string;
        }>;
        toGeneratedOffset(sourceOffset: number): number | undefined;
        toSourceOffset?(generatedOffset: number): number | undefined;
        toSourceRange(
            generatedStart: number,
            generatedLength: number,
            preferredKind?: string
        ): OffsetRange | undefined;
    };
    [key: string]: unknown;
}

export interface TypeScriptRequestBody {
    diagnostics?: TypeScriptDiagnostic[];
    virtualCode?: string;
    [key: string]: unknown;
}

export interface TypeScriptDiagnostic {
    start: number;
    length: number;
    code: number;
    category: number;
    message: string;
    reportsDeprecated?: boolean;
    reportsUnnecessary?: boolean;
}

export interface TypeScriptCompletionEntry {
    name: string;
    kind?: string;
    sortText?: string;
    insertText?: string;
    replacementSpan?: SourceSpan;
}

export interface TypeScriptCompletionDetailsResponse {
    displayParts?: TypeScriptDisplayPart[];
    documentation?: TypeScriptDisplayPart[];
    tags?: TypeScriptTag[];
}

export interface TypeScriptResponse {
    body?: TypeScriptRequestBody | TypeScriptCompletionResponse | TypeScriptCompletionDetailsResponse | TypeScriptHoverResponse | TypeScriptDefinitionResponse | TypeScriptDiagnostic[];
}

export interface TypeScriptCompletionResponse {
    entries?: TypeScriptCompletionEntry[];
}

export interface TypeScriptDisplayPart {
    text: string;
}

export interface TypeScriptTag {
    name: string;
    text?: string | TypeScriptDisplayPart[];
}

export interface TypeScriptHoverResponse {
    textSpan: SourceSpan;
    displayParts?: TypeScriptDisplayPart[];
    documentation?: TypeScriptDisplayPart[];
    tags?: TypeScriptTag[];
    i18nDefinitions?: TypeScriptI18nDefinition[];
}

export interface TypeScriptI18nDefinition extends TypeScriptDefinition {
    locale: string;
    value: string;
}

export interface TypeScriptDefinition {
    fileName: string;
    textSpan: SourceSpan;
}

export interface TypeScriptDefinitionResponse {
    definitions?: TypeScriptDefinition[];
}

export interface XmlOpenTag {
    startOffset: number;
    endOffset: number;
    source: string;
}

export interface ScopeState {
    names: Set<string>;
    declarations: Map<string, AttributeMetadata | undefined>;
}

export interface NativeTagMetadata {
    name: string;
    attributes?: ComponentProp[];
    [key: string]: unknown;
}

export interface RuntimeIssue {
    code: string;
    severity?: 'error' | 'warning' | 'info';
    offset: number;
    length: number;
    attrName?: string;
    tagName?: string;
    value?: string;
    name?: string;
}

export interface RuntimeResourceAnalysis {
    diagnostics: RuntimeIssue[];
    references: ResourceReference[];
    watchFiles?: string[];
}

export interface NativeAttributeDefinition {
    name: string;
    type?: string;
    documentation?: string;
    documentationUrl?: string;
    values?: Array<{
        name: string;
        documentation?: string;
        [key: string]: unknown;
    }>;
}

export interface NativeComponentDefinition {
    name: string;
    documentation?: string;
    documentationUrl?: string;
    attributes: NativeAttributeDefinition[];
}

export interface NativeComponentsModule {
    COMMON_ATTRIBUTES: NativeAttributeDefinition[];
    COMPONENTS: NativeComponentDefinition[];
    ALIPAY_COMPONENTS?: NativeComponentDefinition[];
    [key: string]: unknown;
}

export interface ComponentPropertiesModule {
    analyzeWechatMpComponentProperties(
        filePath: string,
        options?: {
            includeDefinitions?: boolean;
            fileSystem?: FileSystemLike;
            maxDepth?: number;
            sourceProvider?: (filePath: string) => string | undefined;
        }
    ): {
        analyzable: boolean;
        complete: boolean;
        componentKind?: ComponentKind;
        events: ComponentEvent[];
        externalClasses: string[];
        parseError?: string;
        props: Record<string, ComponentProp & {
            definition?: import('@xuchangzju/oak-cli/lib/vscode/wechatMpShared/sharedTypes').ComponentPropertyDefinition['definition'];
            kebabName: string;
            type: string;
        }>;
        sourcePath?: string;
        watchFiles: string[];
    };
    resolveWechatMpPackageComponentSource(
        packageRootPath: string,
        subPath: string,
        options?: {
            extensions?: string[];
            fileSystem?: FileSystemLike;
        }
    ): string | undefined;
}

export interface TemplateChecksModule {
    analyzeLoopScopeDeclarations(
        source: string,
        tags?: unknown[],
        provider?: 'wechat' | 'alipay'
    ): RuntimeIssue[];
    analyzeNativeComponentAttributes(
        source: string,
        tags?: unknown[],
        options?: { provider?: 'wechat' | 'alipay' }
    ): RuntimeIssue[];
    analyzeRelativeResourcePaths(
        filePath: string,
        source: string,
        options: { fileSystem: FileSystemLike; provider?: 'wechat' | 'alipay' }
    ): RuntimeResourceAnalysis;
}

export interface WxmlTag {
    name: string;
    closing?: boolean;
    selfClosing?: boolean;
    startOffset: number;
    nameEndOffset: number;
    endOffset?: number;
    tagEndOffset: number;
    attributes: Array<{
        name: string;
        nameStartOffset?: number;
        nameEndOffset?: number;
        valueStartOffset?: number;
        valueEndOffset?: number;
        value?: string;
        quote?: string;
    }>;
    [key: string]: unknown;
}

export interface FormattingTextToken {
    type: 'text' | 'comment' | 'cdata' | 'processing' | 'declaration';
    raw: string;
    startOffset: number;
    endOffset: number;
}

export interface FormattingTagToken {
    type: 'tag';
    startOffset: number;
    endOffset: number;
    tag: WxmlTag;
}

export type FormattingToken = FormattingTextToken | FormattingTagToken;

export interface FormattingElement {
    type: 'element' | 'root';
    children: FormattingNode[];
    startOffset: number;
    endOffset: number;
    open?: FormattingToken & { tag: WxmlTag };
    close?: FormattingToken & { tag: WxmlTag };
}

export type FormattingNode = FormattingToken | FormattingElement;

export interface FormattingContext {
    eol: string;
    indentUnit: string;
    maxLineLength: number;
    tabSize: number;
}

export interface WxmlTagIssue {
    code: string;
    tag: WxmlTag;
    expectedTagName?: string;
    beforeTagName?: string;
    message?: string;
}

export interface WxmlTagsModule {
    scanWxmlTags(source: string): {
        tags: WxmlTag[];
        incompleteTags: WxmlTag[];
    };
    collectTagIssues(source: string): WxmlTagIssue[];
}

export type WxmlParserAttribute = WxmlTag['attributes'][number] & {
    hasValue: boolean;
    startOffset: number;
    endOffset: number;
    nodeType: 'attribute';
};

export interface WxmlParserNode {
    nodeType: 'root' | 'element' | 'text' | 'comment' | 'cdata' | 'processing' | 'doctype';
    startOffset: number;
    endOffset: number;
    parent?: WxmlParserRoot | WxmlParserElement;
    children?: WxmlParserNode[];
    value?: string;
}

export interface WxmlParserElement extends WxmlParserNode {
    nodeType: 'element';
    tagName: string;
    attributes: WxmlParserAttribute[];
    children: WxmlParserNode[];
    selfClosing: boolean;
    openingComplete: boolean;
    openTagEndOffset?: number;
    closeStartOffset?: number;
    closeEndOffset?: number;
    closeNameEndOffset?: number;
}

export interface WxmlParserRoot extends WxmlParserNode {
    nodeType: 'root';
    source: string;
    children: WxmlParserNode[];
}

export interface WxmlParserDocument {
    issues: Array<WxmlTagIssue & {
        startOffset: number;
        endOffset: number;
        severity: 'error' | 'warning';
    }>;
    incompleteTags: WxmlTag[];
    root: WxmlParserRoot;
    source: string;
    tags: WxmlTag[];
}

export interface WxmlParserModule {
    parseWxml(source: string): WxmlParserDocument;
    getElementChildren(node: WxmlParserNode | undefined): WxmlParserElement[];
    getPreviousElementSibling(node: WxmlParserNode | undefined): WxmlParserElement | undefined;
}

export interface LessClassesModule {
    LessClassStore: new (options?: LessStoreOptions) => {
        get(filePath: string): LessAnalysis;
        clear(): void;
    };
    analyzeLessFile(filePath: string, options?: LessAnalyzeOptions): LessAnalysis;
    collectLessClassDefinitions(
        root: unknown,
        css: string,
        rawSourceMap: unknown,
        lessFilePath: string
    ): Map<string, LessClassDefinition[]>;
    collectLessClassNames(root: unknown): Set<string>;
    createAliasLessPlugin(
        resolveAlias?: Record<string, string>,
        fileSystem?: FileSystemLike
    ): unknown;
    getNodeModulesSearchPaths(
        filePath: string,
        fileSystem?: FileSystemLike
    ): string[];
    parseLessSync(source: string, filePath: string): LessParseResult;
    renderLessSync(
        source: string,
        filePath: string,
        fileSystem?: FileSystemLike,
        options?: LessRenderOptions
    ): LessRenderResult;
    resolveAliasPath(
        request: string,
        aliasMap?: Record<string, string>
    ): string | undefined;
}

export interface OakTypeScriptRuntime {
    source?: string;
    OAK_WECHAT_MP_TS_REQUEST: string;
    createOakVirtualTsx(options: Record<string, unknown>): VirtualTemplate;
    OakSourceMap: new (...args: unknown[]) => {
        toGeneratedOffset(sourceOffset: number): number | undefined;
        toSourceOffset(generatedOffset: number): number | undefined;
        toSourceRange(
            generatedStart: number,
            generatedLength: number,
            preferredKind?: string
        ): OffsetRange | undefined;
    };
    createOakComponentContext(...args: unknown[]): {
        code: string;
        mappings: Array<{
            generatedStart: number;
            generatedLength: number;
            scriptStart: number;
            scriptLength: number;
        }>;
    };
    createOakTemplateTypeScriptDiagnostics(...args: unknown[]): {
        diagnostics: TypeScriptDiagnostic[];
    };
}

export interface VscodeCompatibilityApi {
    workspace: {
        getConfiguration(section: string): {
            get<T>(name: string, defaultValue: T): T;
        };
    };
    extensions: {
        getExtension(id: string): {
            activate(): PromiseLike<unknown>;
            exports: unknown;
        } | undefined;
    };
    window: {
        showWarningMessage<T extends string>(message: string, ...items: T[]): PromiseLike<T | undefined>;
    };
    commands: {
        executeCommand<T = unknown>(command: string, ...args: unknown[]): PromiseLike<T>;
    };
}

export type LocaleMessages = Record<string, Record<string, string>>;
