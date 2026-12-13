import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse, printParseErrorCode, type ParseError } from 'jsonc-parser';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { Diagnostic } from 'vscode-languageserver-types';
import { parseLessSync } from '../analysis/less-classes';

export async function resourceDiagnostics(file: string, extension: string, text: string): Promise<Diagnostic[]> {
    const doc = TextDocument.create(file, extension, 1, text);
    function issue(message: string, start: number, end: number): Diagnostic {
        return { message, severity: 1, source: extension.slice(1), range: { start: doc.positionAt(start), end: doc.positionAt(end) } };
    }
    if (extension === '.json' || extension === '.jsonc') {
        const errors: ParseError[] = [];
        const comments = extension === '.jsonc' || /^(ts|js)config(\..+)?\.json$/iu.test(path.basename(file));
        parse(text, errors, { disallowComments: !comments, allowTrailingComma: comments });
        return errors.map(entry => issue(printParseErrorCode(entry.error), entry.offset, entry.offset + entry.length));
    }
    if (extension === '.less' || extension === '.wxss' || extension === '.acss') {
        const { error } = parseLessSync(text, file);
        if (!error) return [];
        if (!(error instanceof Error && 'index' in error && typeof error.index === 'number')) throw error;
        return [issue(error.message, error.index, error.index + 1)];
    }
    if (['.scss', '.sass', '.css'].includes(extension)) {
        const sass = await import('sass');
        try {
            sass.compile(file, { logger: sass.Logger.silent });
            return [];
        } catch (error) {
            if (!(error instanceof sass.Exception)) throw error;
            if (error.span.url && error.span.url.href !== pathToFileURL(file).href) throw error;
            return [issue(error.sassMessage, error.span.start.offset, error.span.end.offset)];
        }
    }
    throw new Error(`No Oak/TS7 diagnostic provider for ${file}`);
}
