import * as path from 'node:path';
import type * as ts from 'typescript/lib/tsserverlibrary';
import { getI18nRevision, localize, t } from './i18n';

const ENTITY_NAME_MAX_LENGTH = 32;
const STRING_LITERAL_MAX_LENGTH = 24;
const RESERVED_ENTITY_NAMES = new Set([
    'Schema', 'Filter', 'Query', 'SubQuery', 'Entity', 'Selection',
    'Operation', 'File', 'Common', 'Config', 'Configuration', 'Locale',
    'Projection', 'Data',
]);
const RESERVED_ACTION_NAMES = new Set([
    'GenericAction', 'ParticularAction', 'ExcludeRemoveAction',
    'ExcludeUpdateAction', 'ReadOnlyAction', 'AppendOnlyAction',
    'RelationAction',
]);
const UNINDEXED_TYPES = new Set(['Text', 'Image', 'File', 'Object']);
const INTRINSIC_ATTRIBUTES = new Set([
    'id', '$$triggerData$$', '$$triggerUuid$$', '$$createAt$$',
    '$$updateAt$$', '$$deleteAt$$', '$$seq$$',
]);

const ENTITY_DIAGNOSTIC_CODES = Object.freeze({
    MISSING_SCHEMA: 9300,
    INVALID_HERITAGE: 9301,
    INVALID_INHERITED_SCHEMA: 9302,
    INHERITANCE_CYCLE: 9303,
    ENTITY_NAME: 9304,
    ATTRIBUTE_NAME: 9305,
    ATTRIBUTE_TYPE: 9306,
    ATTRIBUTE_CONFLICT: 9307,
    REVERSE_POINTER: 9308,
    REVERSE_POINTER_PAIR: 9309,
    REVERSE_ARRAY: 9310,
    ACTION_DEF: 9311,
    ACTION: 9312,
    ACTION_NAME: 9313,
    RELATION: 9314,
    DECLARATION_ORDER: 9315,
    ENTITY_DESC: 9316,
    LOCALE_MISSING: 9317,
    LOCALE: 9318,
    LOCALE_ENUM: 9319,
    INDEX: 9320,
    INDEX_ATTRIBUTE: 9321,
    INDEX_CONFLICT: 9322,
    METADATA: 9323,
    METADATA_CONFLICT: 9324,
    EMPTY_ENTITY: 9325,
    REVERSE_TARGET: 9326,
    LOCALE_COVERAGE: 9327,
    ANALYSIS_FAILED: 9399,
});

type EntityDiagnosticCode = typeof ENTITY_DIAGNOSTIC_CODES[keyof typeof ENTITY_DIAGNOSTIC_CODES];

interface EntityIssue {
    code: EntityDiagnosticCode;
    node: ts.Node;
    messageKey: string;
    params?: Record<string, string | number | boolean | undefined>;
    category?: ts.DiagnosticCategory;
}

interface AttributeInfo {
    name: string;
    node: ts.Node;
    nameNode: ts.Node;
    type: ts.TypeNode;
    owner: EntityDescriptor;
    stringValues: string[];
    referencedEntity?: EntityDescriptor;
    reverseArray: boolean;
}

interface EntityDescriptor {
    entityName: string;
    fileName: string;
    sourceFile: ts.SourceFile;
    schema?: ts.InterfaceDeclaration;
    entityDescDeclaration?: ts.VariableDeclaration;
    entityDesc?: ts.ObjectLiteralExpression;
    localAttributes: Map<string, AttributeInfo>;
    generatedAttributes: Map<string, AttributeInfo>;
    baseEntities: EntityDescriptor[];
    invalidHeritageNodes: ts.ExpressionWithTypeArguments[];
    actionAliases: ts.TypeAliasDeclaration[];
    stateAliases: ts.TypeAliasDeclaration[];
    actionAlias?: ts.TypeAliasDeclaration;
    relationAlias?: ts.TypeAliasDeclaration;
    actionDefs: ts.VariableDeclaration[];
    issues: EntityIssue[];
}

interface ProjectAnalysis {
    diagnosticsByFile: Map<string, ts.DiagnosticWithLocation[]>;
}

interface IndexInfo {
    attributeKey: string;
    fulltext: boolean;
    name: string;
    node: ts.ObjectLiteralExpression;
    owner: EntityDescriptor;
    semanticKey: string;
}

function normalizeFileName(fileName: string): string {
    const normalized = path.normalize(fileName);
    return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function getEntityProjectRoot(fileName: string): string | undefined {
    const normalized = path.normalize(fileName);
    const marker = `${path.sep}src${path.sep}entities${path.sep}`;
    const index = normalizeFileName(normalized).lastIndexOf(normalizeFileName(marker));
    if (index < 0) {
        return undefined;
    }
    const relative = normalized.slice(index + marker.length);
    if (!relative || relative.includes(path.sep) || !/\.tsx?$/iu.test(relative) || /\.d\.ts$/iu.test(relative)) {
        return undefined;
    }
    return normalized.slice(0, index);
}

function collectEntityExternalFiles(
    typescript: typeof ts,
    project: ts.server.Project
): string[] {
    // Configured projects own their complete file graph. Adding files while that
    // graph is still loading can leave tsserver requests pointing at a stale
    // SourceFile. Inferred projects need this scan so sibling entities that are
    // not imported by the open file still participate in schema diagnostics.
    if (project.projectKind !== typescript.server.ProjectKind.Inferred) {
        return [];
    }
    const roots = new Map<string, string>();
    const projectFileNames = project.getFileNames();
    const knownFiles = new Set(projectFileNames.map(normalizeFileName));
    const addRoot = (root: string | undefined) => {
        if (root) {
            roots.set(normalizeFileName(root), root);
        }
    };
    const currentDirectory = project.getCurrentDirectory();
    if (typescript.sys.directoryExists(path.join(currentDirectory, 'src', 'entities'))) {
        addRoot(currentDirectory);
    }
    projectFileNames.forEach((fileName) => addRoot(getEntityProjectRoot(fileName)));
    const result = new Map<string, string>();
    roots.forEach((root) => {
        const entitiesDirectory = path.join(root, 'src', 'entities');
        if (!typescript.sys.directoryExists(entitiesDirectory)) {
            return;
        }
        typescript.sys.readDirectory(
            entitiesDirectory,
            ['.ts', '.tsx'],
            undefined,
            ['*'],
            1
        ).forEach((fileName) => {
            if (getEntityProjectRoot(fileName)) {
                const normalizedFileName = normalizeFileName(fileName);
                if (!knownFiles.has(normalizedFileName)) {
                    result.set(normalizedFileName, fileName);
                }
            }
        });
    });
    return Array.from(result.values());
}

function getNameText(name: ts.Node | undefined): string | undefined {
    if (!name) {
        return undefined;
    }
    const text = (name as unknown as { text?: unknown }).text;
    if (typeof text === 'string') {
        return text;
    }
    return undefined;
}

function getObjectProperty(
    typescript: typeof ts,
    object: ts.ObjectLiteralExpression,
    name: string
): ts.PropertyAssignment | undefined {
    return object.properties.find((property): property is ts.PropertyAssignment => (
        typescript.isPropertyAssignment(property) && getNameText(property.name) === name
    ));
}

function isStringLiteralLike(typescript: typeof ts, node: ts.Node): node is ts.StringLiteralLike {
    return typescript.isStringLiteral(node) || typescript.isNoSubstitutionTemplateLiteral(node);
}

function findEntityDesc(
    typescript: typeof ts,
    sourceFile: ts.SourceFile
): { declaration?: ts.VariableDeclaration; object?: ts.ObjectLiteralExpression } {
    for (const statement of sourceFile.statements) {
        if (!typescript.isVariableStatement(statement)) {
            continue;
        }
        for (const declaration of statement.declarationList.declarations) {
            const name = getNameText(declaration.name);
            const isTypedEntityDesc = declaration.type
                && typescript.isTypeReferenceNode(declaration.type)
                && getNameText(declaration.type.typeName) === 'EntityDesc';
            if (name !== 'entityDesc' && !isTypedEntityDesc) {
                continue;
            }
            return {
                declaration,
                object: declaration.initializer && typescript.isObjectLiteralExpression(declaration.initializer)
                    ? declaration.initializer
                    : undefined,
            };
        }
    }
    return {};
}

function resolveAliasDeclaration(
    typescript: typeof ts,
    checker: ts.TypeChecker,
    node: ts.Node
): ts.Declaration | undefined {
    let symbol = checker.getSymbolAtLocation(node);
    if (!symbol) {
        return undefined;
    }
    if ((symbol.flags & typescript.SymbolFlags.Alias) !== 0) {
        try {
            symbol = checker.getAliasedSymbol(symbol);
        } catch (_error) {
            return undefined;
        }
    }
    return symbol.declarations?.[0];
}

function collectStringLiteralValues(
    typescript: typeof ts,
    checker: ts.TypeChecker,
    node: ts.TypeNode | undefined,
    visited = new Set<ts.Node>()
): string[] | undefined {
    if (!node || visited.has(node)) {
        return undefined;
    }
    visited.add(node);
    if (typescript.isLiteralTypeNode(node) && isStringLiteralLike(typescript, node.literal)) {
        return [node.literal.text];
    }
    if (typescript.isUnionTypeNode(node)) {
        const result: string[] = [];
        for (const member of node.types) {
            const values = collectStringLiteralValues(typescript, checker, member, visited);
            if (!values) {
                return undefined;
            }
            result.push(...values);
        }
        return result;
    }
    if (typescript.isParenthesizedTypeNode(node)) {
        return collectStringLiteralValues(typescript, checker, node.type, visited);
    }
    if (typescript.isTypeReferenceNode(node)) {
        const declaration = resolveAliasDeclaration(typescript, checker, node.typeName);
        if (declaration && typescript.isTypeAliasDeclaration(declaration)) {
            return collectStringLiteralValues(typescript, checker, declaration.type, visited);
        }
    }
    return undefined;
}

function createDescriptor(
    typescript: typeof ts,
    sourceFile: ts.SourceFile
): EntityDescriptor {
    const entityDesc = findEntityDesc(typescript, sourceFile);
    const descriptor: EntityDescriptor = {
        entityName: path.basename(sourceFile.fileName).replace(/\.d\.ts$/iu, '').replace(/\.tsx?$/iu, ''),
        fileName: normalizeFileName(sourceFile.fileName),
        sourceFile,
        schema: undefined,
        entityDescDeclaration: entityDesc.declaration,
        entityDesc: entityDesc.object,
        localAttributes: new Map(),
        generatedAttributes: new Map(),
        baseEntities: [],
        invalidHeritageNodes: [],
        actionAliases: [],
        stateAliases: [],
        actionAlias: undefined,
        relationAlias: undefined,
        actionDefs: [],
        issues: [],
    };
    for (const statement of sourceFile.statements) {
        if (typescript.isInterfaceDeclaration(statement) && statement.name.text === 'Schema') {
            descriptor.schema = statement;
        }
        if (typescript.isTypeAliasDeclaration(statement)) {
            if (statement.name.text === 'Action') {
                descriptor.actionAlias = statement;
            }
            if (statement.name.text === 'Relation') {
                descriptor.relationAlias = statement;
            }
            if (statement.name.text.endsWith('Action')) {
                descriptor.actionAliases.push(statement);
            }
            if (statement.name.text.endsWith('State')) {
                descriptor.stateAliases.push(statement);
            }
        }
        if (typescript.isVariableStatement(statement)) {
            statement.declarationList.declarations.forEach((declaration) => {
                const name = getNameText(declaration.name);
                const typeName = declaration.type && typescript.isTypeReferenceNode(declaration.type)
                    ? getNameText(declaration.type.typeName)
                    : undefined;
                if (name?.endsWith('ActionDef') || typeName === 'ActionDef') {
                    descriptor.actionDefs.push(declaration);
                }
            });
        }
    }
    return descriptor;
}

function addIssue(
    descriptor: EntityDescriptor,
    code: EntityDiagnosticCode,
    node: ts.Node,
    messageKey: string,
    params?: EntityIssue['params'],
    category?: ts.DiagnosticCategory
): void {
    descriptor.issues.push({ code, node, messageKey, params, category });
}

function validateName(
    descriptor: EntityDescriptor,
    code: EntityDiagnosticCode,
    node: ts.Node,
    name: string,
    entity: boolean
): void {
    const file = path.basename(descriptor.sourceFile.fileName);
    const valid = entity
        ? /[A-Z][a-z|A-Z|0-9]+/iu
        : /[a-z][a-z|A-Z|0-9]+/iu;
    const details: string[] = [];
    if (name.length > ENTITY_NAME_MAX_LENGTH) {
        details.push(localize(
            `length ${name.length} exceeds ${ENTITY_NAME_MAX_LENGTH}`,
            `长度 ${name.length} 超过 ${ENTITY_NAME_MAX_LENGTH}`
        ));
    }
    if (!valid.test(name)) {
        details.push(entity
            ? localize(
                'must start with an uppercase letter and contain only letters and digits',
                '必须以大写字母开头且只能包含字母和数字'
            )
            : localize(
                'must start with a lowercase letter and contain only letters and digits',
                '必须以小写字母开头且只能包含字母和数字'
            ));
    }
    if (entity && Array.from(RESERVED_ENTITY_NAMES).some((reserved) => name === reserved || name.startsWith(reserved))) {
        details.push(localize('uses a reserved system name or prefix', '使用了系统保留名称或前缀'));
    }
    if (details.length > 0) {
        addIssue(
            descriptor,
            code,
            node,
            entity ? 'diagnostic.entityNameInvalid' : 'diagnostic.entityAttributeNameInvalid',
            { file, name, detail: details.join('；') }
        );
    }
}

function resolveEntityFromTypeNode(
    typescript: typeof ts,
    checker: ts.TypeChecker,
    node: ts.TypeNode,
    descriptorsByFile: Map<string, EntityDescriptor>
): EntityDescriptor | undefined {
    if (!typescript.isTypeReferenceNode(node)) {
        return undefined;
    }
    const declaration = resolveAliasDeclaration(typescript, checker, node.typeName);
    if (!declaration) {
        return undefined;
    }
    return descriptorsByFile.get(normalizeFileName(declaration.getSourceFile().fileName));
}

function validateSchemaAndAttributes(
    typescript: typeof ts,
    checker: ts.TypeChecker,
    descriptor: EntityDescriptor,
    descriptorsByFile: Map<string, EntityDescriptor>
): void {
    const file = path.basename(descriptor.sourceFile.fileName);
    validateName(descriptor, ENTITY_DIAGNOSTIC_CODES.ENTITY_NAME, descriptor.sourceFile, descriptor.entityName, true);
    const schema = descriptor.schema;
    if (!schema) {
        addIssue(
            descriptor,
            ENTITY_DIAGNOSTIC_CODES.MISSING_SCHEMA,
            descriptor.sourceFile,
            'diagnostic.entityMissingSchema',
            { file }
        );
        return;
    }
    const heritageTypes = schema.heritageClauses?.flatMap((clause) => Array.from(clause.types)) || [];
    if (heritageTypes.length === 0) {
        addIssue(
            descriptor,
            ENTITY_DIAGNOSTIC_CODES.INVALID_HERITAGE,
            schema.name,
            'diagnostic.entityInvalidHeritage',
            { file, detail: localize('missing an extends clause', '缺少 extends 声明') }
        );
    }
    for (const heritage of heritageTypes) {
        if (!typescript.isIdentifier(heritage.expression)) {
            descriptor.invalidHeritageNodes.push(heritage);
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INVALID_HERITAGE, heritage, 'diagnostic.entityInvalidHeritage', {
                file,
                detail: localize('heritage entries must be simple identifiers', '继承项必须是简单标识符'),
            });
            continue;
        }
        if (heritage.expression.text === 'EntityShape') {
            continue;
        }
        const aliasSymbol = checker.getSymbolAtLocation(heritage.expression);
        const aliasDeclaration = aliasSymbol?.declarations?.[0];
        const importedAsSchema = aliasDeclaration
            && typescript.isImportSpecifier(aliasDeclaration)
            && aliasDeclaration.propertyName?.text === 'Schema';
        const target = resolveAliasDeclaration(typescript, checker, heritage.expression);
        const base = target
            ? descriptorsByFile.get(normalizeFileName(target.getSourceFile().fileName))
            : undefined;
        if (!importedAsSchema || !target || !typescript.isInterfaceDeclaration(target) || target.name.text !== 'Schema') {
            descriptor.invalidHeritageNodes.push(heritage);
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INVALID_INHERITED_SCHEMA, heritage, 'diagnostic.entityInvalidInheritedSchema', {
                file,
                name: heritage.expression.text,
                detail: localize(
                    'use import { Schema as Alias } from ...',
                    '请使用 import { Schema as 别名 } from ...'
                ),
            });
            continue;
        }
        if (base) {
            descriptor.baseEntities.push(base);
        }
    }
    for (const member of schema.members) {
        if (!typescript.isPropertySignature(member)) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_TYPE, member, 'diagnostic.entityAttributeTypeInvalid', {
                file,
                name: member.getText(descriptor.sourceFile),
                detail: localize('Schema members must be property signatures', 'Schema 成员必须是属性签名'),
            });
            continue;
        }
        const name = getNameText(member.name);
        if (!name) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_NAME, member.name, 'diagnostic.entityAttributeNameInvalid', {
                file,
                name: member.name.getText(descriptor.sourceFile),
                detail: localize('the attribute name must be an Identifier', '属性名必须是 Identifier'),
            });
            continue;
        }
        validateName(descriptor, ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_NAME, member.name, name, false);
        if (!member.type) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_TYPE, member.name, 'diagnostic.entityAttributeTypeInvalid', {
                file,
                name,
                detail: localize('an explicit type declaration is required', '缺少明确的类型定义'),
            });
            continue;
        }
        const stringValues = collectStringLiteralValues(typescript, checker, member.type) || [];
        const attribute: AttributeInfo = {
            name,
            node: member,
            nameNode: member.name,
            type: member.type,
            owner: descriptor,
            stringValues,
            referencedEntity: undefined,
            reverseArray: false,
        };
        if (typescript.isTypeReferenceNode(member.type) && getNameText(member.type.typeName) === 'Array') {
            const argumentsList = member.type.typeArguments;
            if (!argumentsList || argumentsList.length !== 1) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.REVERSE_ARRAY, member.type, 'diagnostic.entityReverseArrayInvalid', {
                    file,
                    name,
                    detail: localize(
                        'Array must have exactly one entity Schema type argument',
                        'Array 必须有且仅有一个实体 Schema 类型参数'
                    ),
                });
            } else {
                attribute.reverseArray = true;
                attribute.referencedEntity = resolveEntityFromTypeNode(typescript, checker, argumentsList[0], descriptorsByFile);
                if (!attribute.referencedEntity) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.REVERSE_ARRAY, argumentsList[0], 'diagnostic.entityReverseArrayInvalid', {
                        file,
                        name,
                        detail: localize(
                            `${argumentsList[0].getText(descriptor.sourceFile)} is not a resolvable entity Schema in this project`,
                            `${argumentsList[0].getText(descriptor.sourceFile)} 不是当前项目中可解析的实体 Schema`
                        ),
                    });
                }
            }
        } else if (typescript.isArrayTypeNode(member.type)) {
            attribute.reverseArray = true;
            attribute.referencedEntity = resolveEntityFromTypeNode(typescript, checker, member.type.elementType, descriptorsByFile);
            if (!attribute.referencedEntity) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.REVERSE_ARRAY, member.type.elementType, 'diagnostic.entityReverseArrayInvalid', {
                    file,
                    name,
                    detail: localize(
                        `${member.type.elementType.getText(descriptor.sourceFile)} is not a resolvable entity Schema in this project`,
                        `${member.type.elementType.getText(descriptor.sourceFile)} 不是当前项目中可解析的实体 Schema`
                    ),
                });
            }
        }
        if (stringValues.length > 0) {
            stringValues.forEach((value) => {
                const details: string[] = [];
                if (!value) {
                    details.push(localize('enum values cannot be empty', '枚举值不能为空'));
                }
                if (value.includes('$')) {
                    details.push(localize("enum values cannot contain '$'", "枚举值不能包含 '$'"));
                }
                if (value.length >= STRING_LITERAL_MAX_LENGTH) {
                    details.push(localize(
                        `enum value length must be less than ${STRING_LITERAL_MAX_LENGTH}`,
                        `枚举值长度必须小于 ${STRING_LITERAL_MAX_LENGTH}`
                    ));
                }
                if (details.length > 0) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_TYPE, member.type!, 'diagnostic.entityAttributeTypeInvalid', {
                        file,
                        name,
                        detail: `${JSON.stringify(value)}：${details.join('；')}`,
                    });
                }
            });
        }
        if (name === 'entity' || name === 'entityId') {
            const expected = name === 'entity' ? 32 : 64;
            const typeArguments = typescript.isTypeReferenceNode(member.type)
                && getNameText(member.type.typeName) === 'String'
                ? member.type.typeArguments
                : undefined;
            const lengthNode = typeArguments?.[0];
            const length = lengthNode && typescript.isLiteralTypeNode(lengthNode)
                && typescript.isNumericLiteral(lengthNode.literal)
                ? Number(lengthNode.literal.text)
                : undefined;
            if (length === undefined || length > expected) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.REVERSE_POINTER, member, 'diagnostic.entityReversePointerInvalid', {
                    file,
                    name,
                    detail: localize(
                        `must be String<${expected}> or a shorter length`,
                        `必须定义为 String<${expected}> 或更短长度`
                    ),
                });
            }
        }
        descriptor.localAttributes.set(name, attribute);
    }
}

function collectAllAttributes(
    descriptor: EntityDescriptor,
    visiting = new Set<EntityDescriptor>()
): Map<string, AttributeInfo[]> {
    if (visiting.has(descriptor)) {
        return new Map();
    }
    visiting.add(descriptor);
    const result = new Map<string, AttributeInfo[]>();
    const add = (attribute: AttributeInfo) => {
        const values = result.get(attribute.name) || [];
        if (!values.some((entry) => entry.owner === attribute.owner)) {
            values.push(attribute);
            result.set(attribute.name, values);
        }
    };
    descriptor.baseEntities.forEach((base) => {
        collectAllAttributes(base, new Set(visiting)).forEach((attributes) => attributes.forEach(add));
    });
    descriptor.localAttributes.forEach(add);
    descriptor.generatedAttributes.forEach(add);
    return result;
}

function getActionDefStateAttribute(
    typescript: typeof ts,
    checker: ts.TypeChecker,
    descriptor: EntityDescriptor,
    declaration: ts.VariableDeclaration
): AttributeInfo | undefined {
    const type = declaration.type;
    if (!type || !typescript.isTypeReferenceNode(type) || type.typeArguments?.length !== 2) {
        return undefined;
    }
    const name = getNameText(declaration.name) || declaration.name.getText(descriptor.sourceFile);
    const stateType = type.typeArguments[1];
    const prefix = name.endsWith('ActionDef') ? name.slice(0, -'ActionDef'.length) : name;
    const stateAttributeName = prefix
        ? `${prefix[0].toLowerCase()}${prefix.slice(1)}State`
        : 'state';
    return {
        name: stateAttributeName,
        node: declaration,
        nameNode: declaration.name,
        type: stateType,
        owner: descriptor,
        stringValues: collectStringLiteralValues(typescript, checker, stateType) || [],
        reverseArray: false,
    };
}

function collectGeneratedActionAttributes(
    typescript: typeof ts,
    checker: ts.TypeChecker,
    descriptor: EntityDescriptor
): void {
    descriptor.actionDefs.forEach((declaration) => {
        const attribute = getActionDefStateAttribute(
            typescript,
            checker,
            descriptor,
            declaration
        );
        if (attribute && !descriptor.generatedAttributes.has(attribute.name)) {
            descriptor.generatedAttributes.set(attribute.name, attribute);
        }
    });
}

function hasDeclaredActionStateAttribute(
    descriptor: EntityDescriptor,
    name: string,
    visiting = new Set<EntityDescriptor>()
): boolean {
    if (visiting.has(descriptor)) {
        return false;
    }
    visiting.add(descriptor);
    if (descriptor.localAttributes.has(name)) {
        return true;
    }
    return descriptor.baseEntities.some((base) => (
        collectAllAttributes(base, new Set(visiting)).has(name)
    ));
}

function validateInheritance(
    descriptor: EntityDescriptor,
    typescript: typeof ts
): void {
    const file = path.basename(descriptor.sourceFile.fileName);
    const visit = (current: EntityDescriptor, chain: EntityDescriptor[], visited: Set<EntityDescriptor>) => {
        if (chain.includes(current)) {
            const cycle = [...chain.slice(chain.indexOf(current)), current];
            addIssue(
                descriptor,
                ENTITY_DIAGNOSTIC_CODES.INHERITANCE_CYCLE,
                descriptor.schema?.name || descriptor.sourceFile,
                'diagnostic.entityInheritanceCycle',
                { file, chain: cycle.map((entry) => entry.entityName).join(' -> ') }
            );
            return;
        }
        if (visited.has(current)) {
            return;
        }
        visited.add(current);
        current.baseEntities.forEach((base) => visit(base, [...chain, current], visited));
    };
    visit(descriptor, [], new Set());
    const attributes = collectAllAttributes(descriptor);
    attributes.forEach((origins, name) => {
        if (origins.length <= 1) {
            return;
        }
        const local = descriptor.localAttributes.get(name);
        const node = local?.nameNode || descriptor.schema?.name || descriptor.sourceFile;
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_CONFLICT, node, 'diagnostic.entityAttributeConflict', {
            file,
            name,
            detail: origins.map((entry) => `${entry.owner.entityName}.${name}`).join(
                localize(' and ', ' 与 ')
            ),
        });
    });
    if (attributes.size === 0 && descriptor.schema) {
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.EMPTY_ENTITY, descriptor.schema.name, 'diagnostic.entityEmpty', {
            name: descriptor.entityName,
        });
    }
    const entityOrigins = attributes.get('entity') || [];
    const entityIdOrigins = attributes.get('entityId') || [];
    if ((entityOrigins.length > 0) !== (entityIdOrigins.length > 0)
        || entityOrigins.length > 1
        || entityIdOrigins.length > 1) {
        addIssue(
            descriptor,
            ENTITY_DIAGNOSTIC_CODES.REVERSE_POINTER_PAIR,
            descriptor.schema?.name || descriptor.sourceFile,
            'diagnostic.entityReversePointerPair',
            { file }
        );
    }
    descriptor.localAttributes.forEach((attribute) => {
        if (!attribute.reverseArray || !attribute.referencedEntity) {
            return;
        }
        const targetAttributes = collectAllAttributes(attribute.referencedEntity);
        if (!targetAttributes.has('entity') || !targetAttributes.has('entityId')) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.REVERSE_TARGET, attribute.type, 'diagnostic.entityReverseTargetInvalid', {
                file,
                name: attribute.referencedEntity!.entityName,
            });
        }
    });
    void typescript;
}

function validateActionAndRelation(
    typescript: typeof ts,
    checker: ts.TypeChecker,
    descriptor: EntityDescriptor
): void {
    const file = path.basename(descriptor.sourceFile.fileName);
    descriptor.actionAliases.forEach((declaration) => {
        const values = collectStringLiteralValues(typescript, checker, declaration.type);
        if (!values || values.length === 0) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ACTION, declaration.type, 'diagnostic.entityActionInvalid', {
                file,
                detail: localize(
                    `${declaration.name.text} must be a non-empty string-literal union or valid reference`,
                    `${declaration.name.text} 必须是非空字符串字面量联合或有效引用`
                ),
            });
            return;
        }
        if (RESERVED_ACTION_NAMES.has(declaration.name.text)) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ACTION, declaration.name, 'diagnostic.entityActionInvalid', {
                file,
                detail: localize(
                    `${declaration.name.text} is a reserved Action type name`,
                    `${declaration.name.text} 是保留 Action 类型名称`
                ),
            });
        }
        values.forEach((value) => {
            const details: string[] = [];
            if (!/^[a-z][A-Za-z]+$/u.test(value)) {
                details.push(localize(
                    'must start with a lowercase letter and contain only letters',
                    '必须以小写字母开头且只能包含字母'
                ));
            }
            if (value.length > STRING_LITERAL_MAX_LENGTH) {
                details.push(localize(
                    `length must be less than ${STRING_LITERAL_MAX_LENGTH}`,
                    `长度必须小于 ${STRING_LITERAL_MAX_LENGTH}`
                ));
            }
            if (details.length > 0) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ACTION_NAME, declaration.type, 'diagnostic.entityActionNameInvalid', {
                    file,
                    name: value,
                    detail: details.join('；'),
                });
            }
        });
        if (declaration === descriptor.actionAlias) {
            const seenActions = new Set<string>();
            values.forEach((value) => {
                if (seenActions.has(value)) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ACTION_NAME, declaration.type, 'diagnostic.entityActionNameInvalid', {
                        file,
                        name: value,
                        detail: localize('duplicate action name', '存在同名动作'),
                    });
                }
                seenActions.add(value);
            });
        }
    });
    descriptor.stateAliases.forEach((declaration) => {
        const values = collectStringLiteralValues(typescript, checker, declaration.type);
        if (!values || values.length === 0) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ACTION, declaration.type, 'diagnostic.entityActionInvalid', {
                file,
                detail: localize(
                    `${declaration.name.text} must be a non-empty string-literal union or valid reference`,
                    `${declaration.name.text} 必须是非空字符串字面量联合或有效引用`
                ),
            });
        }
    });
    descriptor.actionDefs.forEach((declaration) => {
        const name = getNameText(declaration.name) || declaration.name.getText(descriptor.sourceFile);
        const type = declaration.type;
        const details: string[] = [];
        if (!type || !typescript.isTypeReferenceNode(type) || getNameText(type.typeName) !== 'ActionDef') {
            details.push(localize(
                'must be explicitly declared as ActionDef<Action, State>',
                '必须显式声明为 ActionDef<Action, State>'
            ));
        } else if (!type.typeArguments || type.typeArguments.length !== 2) {
            details.push(localize(
                'must provide two type arguments <Action, State>',
                '必须提供两个泛型参数 <Action, State>'
            ));
        } else {
            const actionName = typescript.isTypeReferenceNode(type.typeArguments[0])
                ? getNameText(type.typeArguments[0].typeName)
                : undefined;
            const stateName = typescript.isTypeReferenceNode(type.typeArguments[1])
                ? getNameText(type.typeArguments[1].typeName)
                : undefined;
            if (!name.endsWith('ActionDef')) {
                details.push(localize(
                    "the variable name must end with 'ActionDef'",
                    "变量名必须以 'ActionDef' 结尾"
                ));
            }
            if (!actionName?.endsWith('Action') || !stateName?.endsWith('State')) {
                details.push(localize(
                    'the type arguments must end with Action and State respectively',
                    '两个泛型参数必须分别以 Action 和 State 结尾'
                ));
            } else {
                const prefix = name.slice(0, -'ActionDef'.length);
                if (prefix !== actionName.slice(0, -'Action'.length)
                    || prefix !== stateName.slice(0, -'State'.length)) {
                    details.push(localize(
                        'ActionDef, Action, and State must use the same prefix',
                        'ActionDef、Action、State 的前缀必须一致'
                    ));
                }
            }
        }
        if (!declaration.initializer) {
            details.push(localize('missing a runtime initializer', '缺少运行时定义'));
        }
        if (details.length > 0) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ACTION_DEF, declaration, 'diagnostic.entityActionDefInvalid', {
                file,
                name,
                detail: details.join('；'),
            });
        }
        const generatedStateAttribute = getActionDefStateAttribute(
            typescript,
            checker,
            descriptor,
            declaration
        );
        if (generatedStateAttribute) {
            if (hasDeclaredActionStateAttribute(descriptor, generatedStateAttribute.name)) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_CONFLICT, declaration.name, 'diagnostic.entityAttributeConflict', {
                    file,
                    name: generatedStateAttribute.name,
                    detail: localize(
                        'the ActionDef-generated state attribute already exists in Schema or an inherited entity',
                        'ActionDef 生成的状态属性已经存在于 Schema 或继承实体中'
                    ),
                });
            }
        }
    });
    if ((descriptor.actionAliases.length > 0 || descriptor.stateAliases.length > 0)
        && !descriptor.actionAlias) {
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ACTION, descriptor.sourceFile, 'diagnostic.entityActionInvalid', {
            file,
            detail: localize(
                'Action or State is declared but the complete `type Action = ...` alias is missing',
                '定义了 Action 或 State，但缺少完整的 `type Action = ...`'
            ),
        });
    }
    if (descriptor.relationAlias) {
        const relationValues = collectStringLiteralValues(typescript, checker, descriptor.relationAlias.type);
        if (!relationValues || relationValues.length === 0) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.RELATION, descriptor.relationAlias.type, 'diagnostic.entityRelationInvalid', {
                file,
                detail: localize(
                    'Relation must be a string literal, string union, or valid reference',
                    'Relation 只能是字符串字面量、字符串联合或有效引用'
                ),
            });
        } else {
            relationValues.forEach((value) => {
                if (value.length >= STRING_LITERAL_MAX_LENGTH) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.RELATION, descriptor.relationAlias!.type, 'diagnostic.entityRelationInvalid', {
                        file,
                        detail: localize(
                            `Relation ${JSON.stringify(value)} must be shorter than ${STRING_LITERAL_MAX_LENGTH}`,
                            `Relation ${JSON.stringify(value)} 长度必须小于 ${STRING_LITERAL_MAX_LENGTH}`
                        ),
                    });
                }
            });
        }
    }
}

function getMetadataExpression(
    typescript: typeof ts,
    descriptor: EntityDescriptor,
    name: 'actionType' | 'recursiveDepth' | 'localizedContent' | 'style'
): ts.Expression | undefined {
    if (!descriptor.entityDesc) {
        return undefined;
    }
    if (name === 'actionType') {
        const configuration = getObjectProperty(typescript, descriptor.entityDesc, 'configuration');
        if (!configuration || !typescript.isObjectLiteralExpression(configuration.initializer)) {
            return undefined;
        }
        return getObjectProperty(typescript, configuration.initializer, 'actionType')?.initializer;
    }
    return getObjectProperty(typescript, descriptor.entityDesc, name)?.initializer;
}

function staticExpressionKey(
    typescript: typeof ts,
    expression: ts.Expression | undefined
): string | undefined {
    if (!expression) {
        return undefined;
    }
    if (isStringLiteralLike(typescript, expression) || typescript.isNumericLiteral(expression)) {
        return `${expression.kind}:${expression.text}`;
    }
    if (expression.kind === typescript.SyntaxKind.TrueKeyword || expression.kind === typescript.SyntaxKind.FalseKeyword) {
        return `${expression.kind}`;
    }
    if (typescript.isObjectLiteralExpression(expression)) {
        const entries: string[] = [];
        for (const property of expression.properties) {
            if (!typescript.isPropertyAssignment(property)) {
                return undefined;
            }
            const name = getNameText(property.name);
            const value = staticExpressionKey(typescript, property.initializer);
            if (!name || value === undefined) {
                return undefined;
            }
            entries.push(`${name}:${value}`);
        }
        return `{${entries.join(',')}}`;
    }
    if (typescript.isArrayLiteralExpression(expression)) {
        const values = expression.elements.map((element) => (
            typescript.isExpression(element) ? staticExpressionKey(typescript, element) : undefined
        ));
        return values.some((value) => value === undefined) ? undefined : `[${values.join(',')}]`;
    }
    return undefined;
}

function collectEffectiveMetadata(
    typescript: typeof ts,
    descriptor: EntityDescriptor,
    name: 'actionType' | 'recursiveDepth' | 'localizedContent',
    visiting = new Set<EntityDescriptor>()
): string | undefined {
    if (visiting.has(descriptor)) {
        return undefined;
    }
    visiting.add(descriptor);
    const local = staticExpressionKey(typescript, getMetadataExpression(typescript, descriptor, name));
    if (local !== undefined) {
        return local;
    }
    const inherited = descriptor.baseEntities
        .map((base) => collectEffectiveMetadata(typescript, base, name, new Set(visiting)))
        .filter((value): value is string => value !== undefined);
    return inherited[0];
}

function flattenStylePaths(
    typescript: typeof ts,
    expression: ts.Expression | undefined,
    prefix = ''
): Map<string, string> | undefined {
    if (!expression || !typescript.isObjectLiteralExpression(expression)) {
        return expression ? undefined : new Map();
    }
    const result = new Map<string, string>();
    for (const property of expression.properties) {
        if (!typescript.isPropertyAssignment(property)) {
            return undefined;
        }
        const name = getNameText(property.name);
        if (!name) {
            return undefined;
        }
        const pathName = prefix ? `${prefix}.${name}` : name;
        if (typescript.isObjectLiteralExpression(property.initializer)) {
            const nested = flattenStylePaths(typescript, property.initializer, pathName);
            if (!nested) {
                return undefined;
            }
            nested.forEach((value, key) => result.set(key, value));
        } else {
            const value = staticExpressionKey(typescript, property.initializer);
            if (value === undefined) {
                return undefined;
            }
            result.set(pathName, value);
        }
    }
    return result;
}

function collectEffectiveStyle(
    typescript: typeof ts,
    descriptor: EntityDescriptor,
    visiting = new Set<EntityDescriptor>()
): Map<string, string> {
    if (visiting.has(descriptor)) {
        return new Map();
    }
    visiting.add(descriptor);
    const result = new Map<string, string>();
    descriptor.baseEntities.forEach((base) => {
        collectEffectiveStyle(typescript, base, new Set(visiting)).forEach((value, key) => {
            if (!result.has(key)) {
                result.set(key, value);
            }
        });
    });
    flattenStylePaths(typescript, getMetadataExpression(typescript, descriptor, 'style'))?.forEach((value, key) => {
        result.set(key, value);
    });
    return result;
}

function validateInheritedMetadata(
    typescript: typeof ts,
    descriptor: EntityDescriptor
): void {
    const file = path.basename(descriptor.sourceFile.fileName);
    (['actionType', 'recursiveDepth', 'localizedContent'] as const).forEach((name) => {
        const values = descriptor.baseEntities
            .map((base) => ({ base, value: collectEffectiveMetadata(typescript, base, name) }))
            .filter((entry): entry is { base: EntityDescriptor; value: string } => entry.value !== undefined);
        if (new Set(values.map((entry) => entry.value)).size > 1) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.METADATA_CONFLICT, descriptor.schema?.name || descriptor.sourceFile, 'diagnostic.entityMetadataConflict', {
                file,
                name,
                detail: values.map((entry) => entry.base.entityName).join(localize(' and ', ' 与 ')),
            });
        }
    });
    const inheritedStyle = new Map<string, { value: string; base: EntityDescriptor }>();
    descriptor.baseEntities.forEach((base) => {
        collectEffectiveStyle(typescript, base).forEach((value, key) => {
            const previous = inheritedStyle.get(key);
            if (previous && previous.value !== value) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.METADATA_CONFLICT, descriptor.schema?.name || descriptor.sourceFile, 'diagnostic.entityMetadataConflict', {
                    file,
                    name: 'style',
                    detail: `${key}: ${previous.base.entityName}${localize(' and ', ' 与 ')}${base.entityName}`,
                });
            } else if (!previous) {
                inheritedStyle.set(key, { value, base });
            }
        });
    });
}

function getOwnIndexInfos(
    typescript: typeof ts,
    descriptor: EntityDescriptor
): IndexInfo[] {
    if (!descriptor.entityDesc) {
        return [];
    }
    const indexes = getObjectProperty(typescript, descriptor.entityDesc, 'indexes');
    if (!indexes || !typescript.isArrayLiteralExpression(indexes.initializer)) {
        return [];
    }
    const result: IndexInfo[] = [];
    indexes.initializer.elements.forEach((element) => {
        if (!typescript.isObjectLiteralExpression(element)) {
            return;
        }
        const nameProperty = getObjectProperty(typescript, element, 'name');
        const attributesProperty = getObjectProperty(typescript, element, 'attributes');
        if (!nameProperty || !isStringLiteralLike(typescript, nameProperty.initializer)
            || !attributesProperty || !typescript.isArrayLiteralExpression(attributesProperty.initializer)) {
            return;
        }
        const attributes: string[] = [];
        for (const attribute of attributesProperty.initializer.elements) {
            if (!typescript.isObjectLiteralExpression(attribute)) {
                return;
            }
            const attrName = getObjectProperty(typescript, attribute, 'name');
            if (!attrName || !isStringLiteralLike(typescript, attrName.initializer)) {
                return;
            }
            const size = getObjectProperty(typescript, attribute, 'size')?.initializer;
            const direction = getObjectProperty(typescript, attribute, 'direction')?.initializer;
            attributes.push(JSON.stringify({
                name: attrName.initializer.text,
                size: staticExpressionKey(typescript, size),
                direction: staticExpressionKey(typescript, direction),
            }));
        }
        const config = getObjectProperty(typescript, element, 'config')?.initializer;
        const configKey = staticExpressionKey(typescript, config) || '';
        const configObject = config && typescript.isObjectLiteralExpression(config) ? config : undefined;
        const typeProperty = configObject && getObjectProperty(typescript, configObject, 'type');
        const fulltext = !!typeProperty && isStringLiteralLike(typescript, typeProperty.initializer)
            && typeProperty.initializer.text === 'fulltext';
        const attributeKey = `[${attributes.join(',')}]`;
        result.push({
            attributeKey,
            fulltext,
            name: nameProperty.initializer.text,
            node: element,
            owner: descriptor,
            semanticKey: `${attributeKey}:${configKey}`,
        });
    });
    return result;
}

function collectEffectiveIndexes(
    typescript: typeof ts,
    descriptor: EntityDescriptor,
    visiting = new Set<EntityDescriptor>()
): IndexInfo[] {
    if (visiting.has(descriptor)) {
        return [];
    }
    visiting.add(descriptor);
    const result: IndexInfo[] = [];
    descriptor.baseEntities.forEach((base) => {
        collectEffectiveIndexes(typescript, base, new Set(visiting)).forEach((index) => {
            if (!result.some((current) => current.owner === index.owner && current.name === index.name)) {
                result.push(index);
            }
        });
    });
    result.push(...getOwnIndexInfos(typescript, descriptor));
    return result;
}

function validateInheritedIndexes(
    typescript: typeof ts,
    descriptor: EntityDescriptor
): void {
    const inherited = descriptor.baseEntities.flatMap((base) => collectEffectiveIndexes(typescript, base));
    const candidates = [...inherited, ...getOwnIndexInfos(typescript, descriptor)];
    const seen = new Set<string>();
    for (let leftIndex = 0; leftIndex < candidates.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex += 1) {
            const left = candidates[leftIndex];
            const right = candidates[rightIndex];
            if (left.owner === right.owner) {
                continue;
            }
            let severity: ts.DiagnosticCategory | undefined;
            let duplicate = false;
            let detail: string | undefined;
            if (left.name === right.name) {
                if (left.semanticKey === right.semanticKey) {
                    duplicate = true;
                    severity = typescript.DiagnosticCategory.Warning;
                    detail = `${left.name} (${left.owner.entityName}${localize(' and ', ' 与 ')}${right.owner.entityName})`;
                } else {
                    detail = `${left.name}: ${left.owner.entityName}${localize(' conflicts with ', ' 与 ')}${right.owner.entityName}`;
                }
            } else if (left.semanticKey === right.semanticKey) {
                duplicate = true;
                severity = typescript.DiagnosticCategory.Warning;
                detail = `${left.name}${localize(' and ', ' 与 ')}${right.name}`;
            } else if (left.attributeKey === right.attributeKey && left.fulltext === right.fulltext) {
                detail = `${left.name}${localize(' and ', ' 与 ')}${right.name}`;
            } else if (left.fulltext && right.fulltext) {
                detail = localize(
                    `multiple full-text indexes: ${left.name} and ${right.name}`,
                    `存在多个全文索引：${left.name} 与 ${right.name}`
                );
            }
            if (!detail) {
                continue;
            }
            const key = `${duplicate}:${[left.owner.entityName, right.owner.entityName].sort().join(':')}:${[left.name, right.name].sort().join(':')}`;
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            addIssue(
                descriptor,
                ENTITY_DIAGNOSTIC_CODES.INDEX_CONFLICT,
                descriptor.schema?.name || descriptor.sourceFile,
                duplicate ? 'diagnostic.entityIndexDuplicate' : 'diagnostic.entityIndexConflict',
                { file: path.basename(descriptor.sourceFile.fileName), detail },
                severity
            );
        }
    }
}

function validateLocaleAndIndexes(
    typescript: typeof ts,
    descriptor: EntityDescriptor
): void {
    const file = path.basename(descriptor.sourceFile.fileName);
    const declaration = descriptor.entityDescDeclaration;
    if (!declaration) {
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.LOCALE_MISSING, descriptor.sourceFile, 'diagnostic.entityLocaleMissing', { file });
        return;
    }
    if (!descriptor.entityDesc) {
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.ENTITY_DESC, declaration, 'diagnostic.entityDescInvalid', {
            file,
            detail: localize(
                'must be a direct object literal rather than a variable or dynamic expression',
                '必须直接使用对象字面量，不能通过变量或动态表达式间接赋值'
            ),
        });
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.LOCALE_MISSING, declaration, 'diagnostic.entityLocaleMissing', { file });
        return;
    }
    const desc = descriptor.entityDesc;
    const localeProperty = getObjectProperty(typescript, desc, 'locales');
    if (!localeProperty || !typescript.isObjectLiteralExpression(localeProperty.initializer)
        || localeProperty.initializer.properties.length === 0) {
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.LOCALE_MISSING, localeProperty || desc, 'diagnostic.entityLocaleMissing', { file });
    } else {
        const localeObject = localeProperty.initializer;
        localeObject.properties.forEach((localeMember) => {
            if (!typescript.isPropertyAssignment(localeMember)
                || !typescript.isObjectLiteralExpression(localeMember.initializer)) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.LOCALE, localeMember, 'diagnostic.entityLocaleInvalid', {
                    file,
                    detail: localize('each locale must be an object literal', '每种语言必须是对象字面量'),
                });
                return;
            }
            const localeName = getNameText(localeMember.name) || localeMember.name.getText(descriptor.sourceFile);
            const attrProperty = getObjectProperty(typescript, localeMember.initializer, 'attr');
            const attrObject = attrProperty && typescript.isObjectLiteralExpression(attrProperty.initializer)
                ? attrProperty.initializer
                : undefined;
            const localeAttrNames = new Set(
                attrObject?.properties.map((property) => getNameText(property.name)).filter((name): name is string => !!name) || []
            );
            const missingAttrs = Array.from(descriptor.localAttributes.keys()).filter((name) => !localeAttrNames.has(name));
            if (missingAttrs.length > 0) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.LOCALE, attrProperty || localeMember.initializer, 'diagnostic.entityLocaleInvalid', {
                    file,
                    detail: localize(
                        `${localeName}.attr is missing ${missingAttrs.join(', ')}`,
                        `${localeName}.attr 缺少 ${missingAttrs.join(', ')}`
                    ),
                });
            }
            const actionProperty = getObjectProperty(typescript, localeMember.initializer, 'action');
            if (descriptor.actionDefs.length > 0 && (!actionProperty || !typescript.isObjectLiteralExpression(actionProperty.initializer))) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.LOCALE, localeMember.initializer, 'diagnostic.entityLocaleInvalid', {
                    file,
                    detail: localize(
                        `${localeName} is missing action translations`,
                        `${localeName} 缺少 action 定义`
                    ),
                });
            }
            const relationProperty = getObjectProperty(typescript, localeMember.initializer, 'r');
            if (descriptor.relationAlias && (!relationProperty || !typescript.isObjectLiteralExpression(relationProperty.initializer))) {
                addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.LOCALE, localeMember.initializer, 'diagnostic.entityLocaleInvalid', {
                    file,
                    detail: localize(
                        `${localeName} is missing relation translations in r`,
                        `${localeName} 缺少 r 定义`
                    ),
                });
            }
            const enumAttrs = [
                ...descriptor.localAttributes.values(),
                ...descriptor.generatedAttributes.values(),
            ].filter((attribute) => attribute.stringValues.length > 0);
            if (enumAttrs.length > 0) {
                const valuesProperty = getObjectProperty(typescript, localeMember.initializer, 'v');
                const valuesObject = valuesProperty && typescript.isObjectLiteralExpression(valuesProperty.initializer)
                    ? valuesProperty.initializer
                    : undefined;
                if (!valuesObject) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.LOCALE_ENUM, localeMember.initializer, 'diagnostic.entityLocaleInvalid', {
                        file,
                        detail: localize(
                            `${localeName} is missing enum translations in v`,
                            `${localeName} 缺少枚举翻译 v`
                        ),
                    });
                }
            }
        });
        const earlierDeclarations = [
            ...descriptor.actionAliases,
            ...descriptor.stateAliases,
            ...(descriptor.relationAlias ? [descriptor.relationAlias] : []),
            ...descriptor.actionDefs,
        ];
        if (earlierDeclarations.some((node) => node.getStart(descriptor.sourceFile) > declaration.getStart(descriptor.sourceFile))) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.DECLARATION_ORDER, declaration, 'diagnostic.entityDeclarationOrder', { file });
        }
    }

    const allAttributes = collectAllAttributes(descriptor);
    const indexesProperty = getObjectProperty(typescript, desc, 'indexes');
    if (indexesProperty) {
        if (!typescript.isArrayLiteralExpression(indexesProperty.initializer)) {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX, indexesProperty, 'diagnostic.entityIndexInvalid', {
                file,
                detail: localize('indexes must be an array literal', 'indexes 必须是数组字面量'),
            });
        } else {
            const names = new Map<string, ts.ObjectLiteralExpression>();
            const semantics = new Map<string, string>();
            indexesProperty.initializer.elements.forEach((element) => {
                if (!typescript.isObjectLiteralExpression(element)) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX, element, 'diagnostic.entityIndexInvalid', {
                        file,
                        detail: localize('each index must be an object literal', '每个索引必须是对象字面量'),
                    });
                    return;
                }
                const nameProperty = getObjectProperty(typescript, element, 'name');
                const attrsProperty = getObjectProperty(typescript, element, 'attributes');
                const indexName = nameProperty && isStringLiteralLike(typescript, nameProperty.initializer)
                    ? nameProperty.initializer.text
                    : undefined;
                if (!indexName) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX, nameProperty || element, 'diagnostic.entityIndexInvalid', {
                        file,
                        detail: localize('index name must be a string literal', '索引 name 必须是字符串字面量'),
                    });
                } else if (names.has(indexName)) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX_CONFLICT, nameProperty!, 'diagnostic.entityIndexConflict', {
                        file,
                        detail: localize(`duplicate index name ${indexName}`, `索引名称 ${indexName} 重复`),
                    });
                } else {
                    names.set(indexName, element);
                }
                if (!attrsProperty || !typescript.isArrayLiteralExpression(attrsProperty.initializer)) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX, attrsProperty || element, 'diagnostic.entityIndexInvalid', {
                        file,
                        detail: localize(
                            `attributes for index ${indexName || '<unknown>'} must be an array`,
                            `索引 ${indexName || '<unknown>'} 的 attributes 必须是数组`
                        ),
                    });
                    return;
                }
                const configProperty = getObjectProperty(typescript, element, 'config');
                const configObject = configProperty && typescript.isObjectLiteralExpression(configProperty.initializer)
                    ? configProperty.initializer
                    : undefined;
                const typeProperty = configObject && getObjectProperty(typescript, configObject, 'type');
                const fulltext = !!typeProperty && isStringLiteralLike(typescript, typeProperty.initializer)
                    && typeProperty.initializer.text === 'fulltext';
                const attrNames: string[] = [];
                attrsProperty.initializer.elements.forEach((attributeElement) => {
                    if (!typescript.isObjectLiteralExpression(attributeElement)) {
                        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX, attributeElement, 'diagnostic.entityIndexInvalid', {
                            file,
                            detail: localize(
                                `attribute entries for index ${indexName || '<unknown>'} must be objects`,
                                `索引 ${indexName || '<unknown>'} 的 attributes 元素必须是对象`
                            ),
                        });
                        return;
                    }
                    const attrNameProperty = getObjectProperty(typescript, attributeElement, 'name');
                    const attrName = attrNameProperty && isStringLiteralLike(typescript, attrNameProperty.initializer)
                        ? attrNameProperty.initializer.text
                        : undefined;
                    if (!attrName) {
                        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX, attrNameProperty || attributeElement, 'diagnostic.entityIndexInvalid', {
                            file,
                            detail: localize(
                                `attribute name for index ${indexName || '<unknown>'} must be a string`,
                                `索引 ${indexName || '<unknown>'} 的属性 name 必须是字符串`
                            ),
                        });
                        return;
                    }
                    attrNames.push(attrName);
                    if (INTRINSIC_ATTRIBUTES.has(attrName)) {
                        return;
                    }
                    const attribute = allAttributes.get(attrName)?.[0];
                    if (!attribute) {
                        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX_ATTRIBUTE, attrNameProperty!, 'diagnostic.entityIndexAttributeInvalid', {
                            file,
                            index: indexName || '<unknown>',
                            name: attrName,
                            detail: localize('the attribute does not exist in Schema', 'Schema 中不存在该属性'),
                        });
                        return;
                    }
                    const attrType = attribute.type;
                    const typeName = attrType && typescript.isTypeReferenceNode(attrType)
                        ? getNameText(attrType.typeName)
                        : undefined;
                    if (fulltext && typeName && !['Text', 'String'].includes(typeName)) {
                        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX_ATTRIBUTE, attrNameProperty!, 'diagnostic.entityIndexAttributeInvalid', {
                            file,
                            index: indexName || '<unknown>',
                            name: attrName,
                            detail: localize('full-text indexes only allow Text/String', '全文索引只允许 Text/String'),
                        });
                    }
                    if (!fulltext && typeName && UNINDEXED_TYPES.has(typeName)) {
                        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX_ATTRIBUTE, attrNameProperty!, 'diagnostic.entityIndexAttributeInvalid', {
                            file,
                            index: indexName || '<unknown>',
                            name: attrName,
                            detail: localize(
                                `${typeName} cannot be used in a normal index`,
                                `${typeName} 不可用于普通索引`
                            ),
                        });
                    }
                });
                const semantic = JSON.stringify({ fulltext, attrNames });
                if (semantics.has(semantic) && semantics.get(semantic) !== indexName) {
                    addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.INDEX_CONFLICT, element, 'diagnostic.entityIndexConflict', {
                        file,
                        detail: localize(
                            `index ${indexName || '<unknown>'} has the same fields and configuration as ${semantics.get(semantic)}`,
                            `索引 ${indexName || '<unknown>'} 与 ${semantics.get(semantic)} 的字段和配置完全相同`
                        ),
                    });
                } else if (indexName) {
                    semantics.set(semantic, indexName);
                }
            });
        }
    }

    const recursiveDepth = getObjectProperty(typescript, desc, 'recursiveDepth');
    if (recursiveDepth && !typescript.isNumericLiteral(recursiveDepth.initializer)) {
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.METADATA, recursiveDepth, 'diagnostic.entityMetadataInvalid', {
            file,
            name: 'recursiveDepth',
            detail: localize('must be a numeric literal', '必须是数字字面量'),
        });
    }
    const localizedContent = getObjectProperty(typescript, desc, 'localizedContent');
    if (localizedContent && !typescript.isObjectLiteralExpression(localizedContent.initializer)) {
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.METADATA, localizedContent, 'diagnostic.entityMetadataInvalid', {
            file,
            name: 'localizedContent',
            detail: localize('must be an object literal', '必须是对象字面量'),
        });
    }
    const style = getObjectProperty(typescript, desc, 'style');
    if (style && !typescript.isObjectLiteralExpression(style.initializer)) {
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.METADATA, style, 'diagnostic.entityMetadataInvalid', {
            file,
            name: 'style',
            detail: localize('must be an object literal', '必须是对象字面量'),
        });
    }
    const configuration = getObjectProperty(typescript, desc, 'configuration');
    if (configuration && !typescript.isObjectLiteralExpression(configuration.initializer)) {
        addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.METADATA, configuration, 'diagnostic.entityMetadataInvalid', {
            file,
            name: 'configuration',
            detail: localize('must be an object literal', '必须是对象字面量'),
        });
    } else if (configuration && descriptor.actionDefs.length > 0) {
        const actionType = getObjectProperty(typescript, configuration.initializer as ts.ObjectLiteralExpression, 'actionType');
        if (actionType && isStringLiteralLike(typescript, actionType.initializer) && actionType.initializer.text !== 'crud') {
            addIssue(descriptor, ENTITY_DIAGNOSTIC_CODES.METADATA, actionType, 'diagnostic.entityMetadataInvalid', {
                file,
                name: 'configuration.actionType',
                detail: localize(
                    'actionType must be crud when ActionDef is declared',
                    '定义了 ActionDef 时 actionType 必须为 crud'
                ),
            });
        }
    }
}

function getLocaleNames(
    typescript: typeof ts,
    descriptor: EntityDescriptor,
    visiting = new Set<EntityDescriptor>()
): Set<string> {
    if (visiting.has(descriptor)) {
        return new Set();
    }
    visiting.add(descriptor);
    const result = new Set<string>();
    descriptor.baseEntities.forEach((base) => {
        getLocaleNames(typescript, base, new Set(visiting)).forEach((name) => result.add(name));
    });
    if (!descriptor.entityDesc) {
        return result;
    }
    const locales = getObjectProperty(typescript, descriptor.entityDesc, 'locales');
    if (locales && typescript.isObjectLiteralExpression(locales.initializer)) {
        locales.initializer.properties.forEach((property) => {
            const name = getNameText(property.name);
            if (name) {
                result.add(name);
            }
        });
    }
    return result;
}

function validateLocaleCoverage(
    typescript: typeof ts,
    descriptors: EntityDescriptor[]
): void {
    const localeByDescriptor = new Map(
        descriptors.map((descriptor) => [descriptor, getLocaleNames(typescript, descriptor)])
    );
    const projectLocales = new Set<string>();
    localeByDescriptor.forEach((locales) => locales.forEach((locale) => projectLocales.add(locale)));
    descriptors.forEach((descriptor) => {
        if (!descriptor.entityDesc) {
            return;
        }
        const locales = localeByDescriptor.get(descriptor)!;
        projectLocales.forEach((locale) => {
            if (locales.has(locale)) {
                return;
            }
            addIssue(
                descriptor,
                ENTITY_DIAGNOSTIC_CODES.LOCALE_COVERAGE,
                descriptor.entityDescDeclaration || descriptor.sourceFile,
                'diagnostic.entityLocaleCoverage',
                { file: path.basename(descriptor.sourceFile.fileName), locale },
                locale === 'zh_CN'
                    ? typescript.DiagnosticCategory.Error
                    : typescript.DiagnosticCategory.Warning
            );
        });
    });
}

function issueToDiagnostic(
    typescript: typeof ts,
    descriptor: EntityDescriptor,
    issue: EntityIssue
): ts.DiagnosticWithLocation {
    const sourceFile = descriptor.sourceFile;
    let start = issue.node.getStart(sourceFile);
    let length = issue.node.getWidth(sourceFile);
    if (issue.node === sourceFile) {
        start = 0;
        length = Math.max(1, Math.min(sourceFile.text.length, path.basename(sourceFile.fileName).length));
    }
    return {
        category: issue.category ?? typescript.DiagnosticCategory.Error,
        code: issue.code,
        file: sourceFile,
        start,
        length: Math.max(1, length),
        messageText: t(issue.messageKey, issue.params),
        source: 'oak-assistant',
    };
}

function analyzeEntityProject(
    typescript: typeof ts,
    program: ts.Program,
    root: string
): ProjectAnalysis {
    const normalizedRoot = normalizeFileName(root);
    const checker = program.getTypeChecker();
    const descriptors = program.getSourceFiles()
        .filter((sourceFile) => getEntityProjectRoot(sourceFile.fileName) !== undefined)
        .filter((sourceFile) => normalizeFileName(getEntityProjectRoot(sourceFile.fileName)!) === normalizedRoot)
        .map((sourceFile) => createDescriptor(typescript, sourceFile));
    const descriptorsByFile = new Map(descriptors.map((descriptor) => [descriptor.fileName, descriptor]));
    const allDescriptors = [...descriptors];
    for (let index = 0; index < allDescriptors.length; index += 1) {
        const descriptor = allDescriptors[index];
        descriptor.sourceFile.statements.forEach((statement) => {
            if (!typescript.isImportDeclaration(statement)
                || !statement.importClause?.namedBindings
                || !typescript.isNamedImports(statement.importClause.namedBindings)) {
                return;
            }
            statement.importClause.namedBindings.elements.forEach((element) => {
                if (element.propertyName?.text !== 'Schema') {
                    return;
                }
                const declaration = resolveAliasDeclaration(typescript, checker, element.name);
                if (!declaration || !typescript.isInterfaceDeclaration(declaration) || declaration.name.text !== 'Schema') {
                    return;
                }
                const sourceFile = declaration.getSourceFile();
                const fileName = normalizeFileName(sourceFile.fileName);
                if (!descriptorsByFile.has(fileName)) {
                    const referenced = createDescriptor(typescript, sourceFile);
                    descriptorsByFile.set(fileName, referenced);
                    allDescriptors.push(referenced);
                }
            });
        });
    }
    allDescriptors.forEach((descriptor) => {
        validateSchemaAndAttributes(typescript, checker, descriptor, descriptorsByFile);
    });
    allDescriptors.forEach((descriptor) => {
        collectGeneratedActionAttributes(typescript, checker, descriptor);
    });
    descriptors.forEach((descriptor) => {
        validateActionAndRelation(typescript, checker, descriptor);
        validateInheritance(descriptor, typescript);
        validateLocaleAndIndexes(typescript, descriptor);
        validateInheritedMetadata(typescript, descriptor);
        validateInheritedIndexes(typescript, descriptor);
    });
    validateLocaleCoverage(typescript, descriptors);
    const diagnosticsByFile = new Map<string, ts.DiagnosticWithLocation[]>();
    descriptors.forEach((descriptor) => {
        const seen = new Set<string>();
        const diagnostics = descriptor.issues
            .map((issue) => issueToDiagnostic(typescript, descriptor, issue))
            .filter((diagnostic) => {
                const key = `${diagnostic.code}:${diagnostic.start}:${diagnostic.length}:${diagnostic.messageText}`;
                if (seen.has(key)) {
                    return false;
                }
                seen.add(key);
                return true;
            })
            .sort((left, right) => (left.start || 0) - (right.start || 0) || left.code - right.code);
        diagnosticsByFile.set(descriptor.fileName, diagnostics);
    });
    return { diagnosticsByFile };
}

function createEntityDiagnosticsLanguageService(
    typescript: typeof ts,
    info: ts.server.PluginCreateInfo,
    languageService: ts.LanguageService
): ts.LanguageService {
    let cachedProgram: ts.Program | undefined;
    let cachedProjectVersion = '';
    let cachedLocaleRevision = -1;
    let analyses = new Map<string, ProjectAnalysis>();
    const getDiagnostics = (fileName: string): ts.DiagnosticWithLocation[] => {
        const root = getEntityProjectRoot(fileName);
        if (!root) {
            return [];
        }
        const program = languageService.getProgram();
        if (!program) {
            return [];
        }
        const projectVersion = info.project.getProjectVersion();
        const localeRevision = getI18nRevision();
        if (program !== cachedProgram
            || projectVersion !== cachedProjectVersion
            || localeRevision !== cachedLocaleRevision) {
            cachedProgram = program;
            cachedProjectVersion = projectVersion;
            cachedLocaleRevision = localeRevision;
            analyses = new Map();
        }
        const rootKey = normalizeFileName(root);
        let analysis = analyses.get(rootKey);
        if (!analysis) {
            try {
                analysis = analyzeEntityProject(typescript, program, root);
            } catch (error) {
                const sourceFile = program.getSourceFile(fileName);
                if (!sourceFile) {
                    return [];
                }
                return [{
                    category: typescript.DiagnosticCategory.Error,
                    code: ENTITY_DIAGNOSTIC_CODES.ANALYSIS_FAILED,
                    file: sourceFile,
                    start: 0,
                    length: Math.max(1, Math.min(sourceFile.text.length, 1)),
                    messageText: t('diagnostic.entityAnalysisFailed', {
                        error: error instanceof Error ? error.message : String(error),
                    }),
                    source: 'oak-assistant',
                }];
            }
            analyses.set(rootKey, analysis);
        }
        return analysis.diagnosticsByFile.get(normalizeFileName(fileName)) || [];
    };
    const proxy = Object.create(languageService) as ts.LanguageService;
    proxy.getSemanticDiagnostics = (fileName: string) => [
        ...languageService.getSemanticDiagnostics(fileName),
        ...getDiagnostics(fileName),
    ];
    proxy.getDocumentHighlights = (
        fileName: string,
        position: number,
        filesToSearch: string[]
    ) => {
        const program = languageService.getProgram();
        if (!program?.getSourceFile(fileName)) {
            return undefined;
        }
        return languageService.getDocumentHighlights(
            fileName,
            position,
            filesToSearch
        );
    };
    return proxy;
}

export {
    ENTITY_DIAGNOSTIC_CODES,
    analyzeEntityProject,
    collectEntityExternalFiles,
    createEntityDiagnosticsLanguageService,
    getEntityProjectRoot,
};
